using System;
using System.Diagnostics;
using System.Drawing;
using System.IO;
using System.IO.Compression;
using System.Reflection;
using System.Runtime.InteropServices;
using System.Threading.Tasks;
using System.Windows.Forms;
using Microsoft.Win32;

namespace GestorDocumentalSetup
{
    internal static class Program
    {
        internal const string AppName = "Gestor Documental IA";
        internal const string AppDisplayName = "Gestor Documental con Agente IA";
        internal const string AppVersion = "1.0.0";

        [STAThread]
        private static int Main(string[] args)
        {
            bool silent = false;
            foreach (string arg in args)
            {
                string norm = (arg ?? string.Empty).Trim().ToLowerInvariant();
                if (norm == "/s" || norm == "-s" || norm == "/silent" || norm == "-silent" || norm == "--silent")
                {
                    silent = true;
                }
            }

            if (silent)
            {
                string error;
                return RunInstallation(out error) ? 0 : 1;
            }

            Application.EnableVisualStyles();
            Application.SetCompatibleTextRenderingDefault(false);
            Application.Run(new SetupForm());
            return 0;
        }

        internal static string GetInstallDir()
        {
            return Path.Combine(
                Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),
                "Programs",
                "GestorDocumentalIA"
            );
        }

        internal static string GetWorkspaceDir()
        {
            string docsRoot = Environment.GetFolderPath(Environment.SpecialFolder.MyDocuments);
            if (string.IsNullOrWhiteSpace(docsRoot))
            {
                docsRoot = Path.Combine(
                    Environment.GetFolderPath(Environment.SpecialFolder.UserProfile),
                    "Documents"
                );
            }
            return Path.Combine(docsRoot, "GestorDocumentalIA");
        }

        internal static void ExtractEmbeddedResource(string resourceName, string targetPath)
        {
            Assembly asm = Assembly.GetExecutingAssembly();
            using (Stream stream = asm.GetManifestResourceStream(resourceName))
            {
                if (stream == null)
                {
                    throw new InvalidOperationException("No se encontró el recurso embebido: " + resourceName);
                }
                using (FileStream fs = File.Create(targetPath))
                {
                    stream.CopyTo(fs);
                }
            }
        }

        private static void StopRunningInstances(string installDir)
        {
            try
            {
                foreach (Process proc in Process.GetProcessesByName("node"))
                {
                    try
                    {
                        string exePath = proc.MainModule != null ? proc.MainModule.FileName : null;
                        if (!string.IsNullOrEmpty(exePath) &&
                            exePath.StartsWith(installDir, StringComparison.OrdinalIgnoreCase))
                        {
                            proc.Kill();
                            proc.WaitForExit(1500);
                        }
                    }
                    catch
                    {
                        // Ignorar procesos sin acceso
                    }
                }
            }
            catch
            {
                // Ignorar errores de enumeración
            }
        }

        private static void CopyDirectoryOverwrite(string sourceDir, string targetDir)
        {
            Directory.CreateDirectory(targetDir);
            foreach (string file in Directory.GetFiles(sourceDir))
            {
                string dest = Path.Combine(targetDir, Path.GetFileName(file));
                File.Copy(file, dest, true);
            }
            foreach (string subDir in Directory.GetDirectories(sourceDir))
            {
                string dest = Path.Combine(targetDir, Path.GetFileName(subDir));
                CopyDirectoryOverwrite(subDir, dest);
            }
        }

        private static void CreateShortcut(
            string shortcutPath,
            string targetPath,
            string arguments,
            string workingDirectory,
            string description,
            string iconLocation)
        {
            Type shellType = Type.GetTypeFromProgID("WScript.Shell");
            if (shellType == null) return;
            object shell = null;
            object shortcut = null;
            try
            {
                shell = Activator.CreateInstance(shellType);
                shortcut = shellType.InvokeMember(
                    "CreateShortcut",
                    BindingFlags.InvokeMethod,
                    null,
                    shell,
                    new object[] { shortcutPath }
                );
                Type scType = shortcut.GetType();
                scType.InvokeMember("TargetPath", BindingFlags.SetProperty, null, shortcut, new object[] { targetPath });
                if (!string.IsNullOrEmpty(arguments))
                {
                    scType.InvokeMember("Arguments", BindingFlags.SetProperty, null, shortcut, new object[] { arguments });
                }
                if (!string.IsNullOrEmpty(workingDirectory))
                {
                    scType.InvokeMember("WorkingDirectory", BindingFlags.SetProperty, null, shortcut, new object[] { workingDirectory });
                }
                if (!string.IsNullOrEmpty(description))
                {
                    scType.InvokeMember("Description", BindingFlags.SetProperty, null, shortcut, new object[] { description });
                }
                if (!string.IsNullOrEmpty(iconLocation))
                {
                    scType.InvokeMember("IconLocation", BindingFlags.SetProperty, null, shortcut, new object[] { iconLocation });
                }
                scType.InvokeMember("Save", BindingFlags.InvokeMethod, null, shortcut, null);
            }
            finally
            {
                if (shortcut != null && Marshal.IsComObject(shortcut)) Marshal.ReleaseComObject(shortcut);
                if (shell != null && Marshal.IsComObject(shell)) Marshal.ReleaseComObject(shell);
            }
        }

        private static int ComputeDirectorySizeKb(string dirPath)
        {
            long totalBytes = 0;
            try
            {
                foreach (string file in Directory.GetFiles(dirPath, "*", SearchOption.AllDirectories))
                {
                    try { totalBytes += new FileInfo(file).Length; } catch { }
                }
            }
            catch { }
            return (int)Math.Max(1, totalBytes / 1024);
        }

        internal static bool RunInstallation(out string errorMessage)
        {
            errorMessage = string.Empty;
            string tempDir = Path.Combine(Path.GetTempPath(), "gdia_setup_" + Guid.NewGuid().ToString("N").Substring(0, 8));
            Directory.CreateDirectory(tempDir);

            try
            {
                string installDir = GetInstallDir();
                string workspaceDir = GetWorkspaceDir();

                StopRunningInstances(installDir);

                Directory.CreateDirectory(installDir);
                Directory.CreateDirectory(workspaceDir);

                string payloadZip = Path.Combine(tempDir, "app_payload.zip");
                string extractDir = Path.Combine(tempDir, "extracted");
                ExtractEmbeddedResource("app_payload.zip", payloadZip);
                Directory.CreateDirectory(extractDir);
                ZipFile.ExtractToDirectory(payloadZip, extractDir);

                CopyDirectoryOverwrite(extractDir, installDir);

                string launcherExe = Path.Combine(installDir, "Gestor_Documental_IA.exe");
                string iconPath = Path.Combine(installDir, "app.ico");
                string uninstallPs1 = Path.Combine(installDir, "uninstall.ps1");
                string winDir = Environment.GetFolderPath(Environment.SpecialFolder.Windows);

                // Crear lanzador .bat de respaldo para diagnóstico
                string batPath = Path.Combine(installDir, "Gestor_Documental_IA.bat");
                string batContent =
                    "@echo off\r\n" +
                    "chcp 65001 > nul\r\n" +
                    "title " + AppDisplayName + "\r\n" +
                    "cd /d \"" + installDir + "\"\r\n" +
                    "set \"APP_WORKSPACE_DIR=" + workspaceDir + "\"\r\n" +
                    "set \"APP_AUTO_SHUTDOWN=1\"\r\n" +
                    "\"" + installDir + "\\node.exe\" \"" + installDir + "\\server\\desktop-main.js\"\r\n";
                File.WriteAllText(batPath, batContent, new System.Text.UTF8Encoding(false));

                // Accesos directos en Escritorio y Menú Inicio apuntando al .exe nativo
                string desktopDir = Environment.GetFolderPath(Environment.SpecialFolder.DesktopDirectory);
                string startMenuDir = Path.Combine(
                    Environment.GetFolderPath(Environment.SpecialFolder.Programs),
                    AppName
                );
                Directory.CreateDirectory(startMenuDir);

                string iconSpec = File.Exists(iconPath) ? iconPath + ",0" : launcherExe + ",0";

                if (!string.IsNullOrWhiteSpace(desktopDir))
                {
                    CreateShortcut(
                        Path.Combine(desktopDir, AppName + ".lnk"),
                        launcherExe,
                        string.Empty,
                        installDir,
                        AppDisplayName,
                        iconSpec
                    );
                }

                CreateShortcut(
                    Path.Combine(startMenuDir, AppName + ".lnk"),
                    launcherExe,
                    string.Empty,
                    installDir,
                    AppDisplayName,
                    iconSpec
                );

                CreateShortcut(
                    Path.Combine(startMenuDir, "Carpeta de Documentos.lnk"),
                    workspaceDir,
                    string.Empty,
                    workspaceDir,
                    "Abrir carpeta de documentos organizados",
                    Path.Combine(winDir, "System32", "shell32.dll") + ",4"
                );

                if (File.Exists(uninstallPs1))
                {
                    CreateShortcut(
                        Path.Combine(startMenuDir, "Desinstalar " + AppName + ".lnk"),
                        "powershell.exe",
                        "-NoProfile -ExecutionPolicy Bypass -File \"" + uninstallPs1 + "\"",
                        installDir,
                        "Desinstalar " + AppDisplayName,
                        Path.Combine(winDir, "System32", "shell32.dll") + ",131"
                    );
                }

                // Registrar en Aplicaciones instaladas de Windows (HKCU, sin Administrador)
                const string regSubKey = @"Software\Microsoft\Windows\CurrentVersion\Uninstall\GestorDocumentalIA";
                using (RegistryKey key = Registry.CurrentUser.CreateSubKey(regSubKey))
                {
                    if (key != null)
                    {
                        key.SetValue("DisplayName", AppDisplayName, RegistryValueKind.String);
                        key.SetValue("DisplayVersion", AppVersion, RegistryValueKind.String);
                        key.SetValue("Publisher", AppName, RegistryValueKind.String);
                        key.SetValue("InstallLocation", installDir, RegistryValueKind.String);
                        key.SetValue("DisplayIcon", File.Exists(iconPath) ? iconPath : launcherExe, RegistryValueKind.String);
                        key.SetValue("UninstallString", "powershell.exe -NoProfile -ExecutionPolicy Bypass -File \"" + uninstallPs1 + "\"", RegistryValueKind.String);
                        key.SetValue("NoModify", 1, RegistryValueKind.DWord);
                        key.SetValue("NoRepair", 1, RegistryValueKind.DWord);
                        key.SetValue("EstimatedSize", ComputeDirectorySizeKb(installDir), RegistryValueKind.DWord);
                    }
                }

                return true;
            }
            catch (Exception ex)
            {
                errorMessage = ex.Message;
                return false;
            }
            finally
            {
                try
                {
                    if (Directory.Exists(tempDir))
                    {
                        Directory.Delete(tempDir, true);
                    }
                }
                catch
                {
                    // Ignorar limpieza temporal
                }
            }
        }
    }

    internal sealed class SetupForm : Form
    {
        private readonly Button _installBtn;
        private readonly Button _cancelBtn;
        private readonly ProgressBar _progressBar;
        private readonly Label _statusLabel;
        private readonly CheckBox _launchCheck;
        private bool _completed;

        public SetupForm()
        {
            Text = "Instalador — Gestor Documental con Agente IA";
            FormBorderStyle = FormBorderStyle.FixedDialog;
            MaximizeBox = false;
            MinimizeBox = true;
            StartPosition = FormStartPosition.CenterScreen;
            ClientSize = new Size(520, 326);
            BackColor = Color.White;
            Font = new Font("Segoe UI", 9.5f);

            try
            {
                Icon = Icon.ExtractAssociatedIcon(Application.ExecutablePath);
            }
            catch { }

            string installDir = Program.GetInstallDir();
            string docsDir = Program.GetWorkspaceDir();

            var headerPanel = new Panel
            {
                Dock = DockStyle.Top,
                Height = 74,
                BackColor = Color.FromArgb(35, 56, 109)
            };

            var titleLabel = new Label
            {
                Text = "Gestor Documental con Agente IA",
                ForeColor = Color.White,
                Font = new Font("Segoe UI", 14f, FontStyle.Bold),
                AutoSize = true,
                Location = new Point(22, 14)
            };

            var subtitleLabel = new Label
            {
                Text = "Instalación autocontenida (v1.0.0) — No requiere Node.js ni permisos de admin",
                ForeColor = Color.FromArgb(219, 234, 254),
                Font = new Font("Segoe UI", 9f),
                AutoSize = true,
                Location = new Point(24, 42)
            };

            headerPanel.Controls.Add(titleLabel);
            headerPanel.Controls.Add(subtitleLabel);

            var infoLabel = new Label
            {
                Text =
                    "Este asistente instalará la aplicación en tu equipo:\n\n" +
                    "• Programa: " + installDir + "\n" +
                    "• Carpeta de documentos: " + docsDir + "\n" +
                    "• Accesos directos nativos (.exe): Escritorio y Menú Inicio\n" +
                    "• Compatible con cualquier laptop Windows (sin Node.js ni VC++ extra)",
                ForeColor = Color.FromArgb(51, 65, 85),
                Location = new Point(24, 90),
                Size = new Size(472, 108)
            };

            _statusLabel = new Label
            {
                Text = "Listo para instalar.",
                ForeColor = Color.FromArgb(35, 56, 109),
                Location = new Point(24, 204),
                Size = new Size(472, 22)
            };

            _progressBar = new ProgressBar
            {
                Location = new Point(24, 229),
                Size = new Size(472, 18),
                Style = ProgressBarStyle.Continuous,
                Value = 0
            };

            _launchCheck = new CheckBox
            {
                Text = "Abrir Gestor Documental IA al finalizar",
                Checked = true,
                AutoSize = true,
                Location = new Point(24, 264),
                Visible = false
            };

            _installBtn = new Button
            {
                Text = "Instalar ahora",
                BackColor = Color.FromArgb(35, 56, 109),
                ForeColor = Color.White,
                FlatStyle = FlatStyle.Flat,
                Size = new Size(132, 34),
                Location = new Point(268, 272)
            };
            _installBtn.FlatAppearance.BorderSize = 0;
            _installBtn.Click += OnInstallClick;

            _cancelBtn = new Button
            {
                Text = "Cancelar",
                BackColor = Color.FromArgb(241, 245, 249),
                ForeColor = Color.FromArgb(15, 23, 42),
                FlatStyle = FlatStyle.Flat,
                Size = new Size(88, 34),
                Location = new Point(408, 272)
            };
            _cancelBtn.FlatAppearance.BorderColor = Color.FromArgb(203, 213, 225);
            _cancelBtn.Click += (s, e) => Close();

            Controls.Add(headerPanel);
            Controls.Add(infoLabel);
            Controls.Add(_statusLabel);
            Controls.Add(_progressBar);
            Controls.Add(_launchCheck);
            Controls.Add(_installBtn);
            Controls.Add(_cancelBtn);
        }

        private async void OnInstallClick(object sender, EventArgs e)
        {
            if (_completed)
            {
                if (_launchCheck.Checked)
                {
                    string exePath = Path.Combine(Program.GetInstallDir(), "Gestor_Documental_IA.exe");
                    if (File.Exists(exePath))
                    {
                        Process.Start(new ProcessStartInfo
                        {
                            FileName = exePath,
                            WorkingDirectory = Program.GetInstallDir(),
                            UseShellExecute = true
                        });
                    }
                }
                Close();
                return;
            }

            _installBtn.Enabled = false;
            _cancelBtn.Enabled = false;
            _progressBar.Style = ProgressBarStyle.Marquee;
            _statusLabel.Text = "Instalando archivos y creando accesos directos...";

            string error = string.Empty;
            bool ok = await Task.Run(() => Program.RunInstallation(out error));

            _progressBar.Style = ProgressBarStyle.Continuous;
            if (ok)
            {
                _completed = true;
                _progressBar.Value = 100;
                _statusLabel.ForeColor = Color.FromArgb(22, 101, 52);
                _statusLabel.Text = "¡Instalación completada correctamente!";
                _launchCheck.Visible = true;
                _installBtn.Text = "Finalizar";
                _installBtn.Enabled = true;
                _cancelBtn.Visible = false;
                _installBtn.Location = new Point(364, 272);
            }
            else
            {
                _progressBar.Value = 0;
                _statusLabel.ForeColor = Color.FromArgb(185, 28, 28);
                _statusLabel.Text = "Error durante la instalación.";
                _installBtn.Enabled = true;
                _cancelBtn.Enabled = true;
                MessageBox.Show(error, "Error de instalación", MessageBoxButtons.OK, MessageBoxIcon.Error);
            }
        }
    }
}
