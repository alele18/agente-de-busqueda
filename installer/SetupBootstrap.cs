using System;
using System.Diagnostics;
using System.Drawing;
using System.IO;
using System.Reflection;
using System.Threading.Tasks;
using System.Windows.Forms;

namespace GestorDocumentalSetup
{
    internal static class Program
    {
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
                return RunInstallScript(true, out error) ? 0 : 1;
            }

            Application.EnableVisualStyles();
            Application.SetCompatibleTextRenderingDefault(false);
            Application.Run(new SetupForm());
            return 0;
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

        internal static bool RunInstallScript(bool silent, out string errorMessage)
        {
            errorMessage = string.Empty;
            string tempDir = Path.Combine(Path.GetTempPath(), "gdia_setup_" + Guid.NewGuid().ToString("N").Substring(0, 8));
            Directory.CreateDirectory(tempDir);

            try
            {
                string payloadPath = Path.Combine(tempDir, "app_payload.zip");
                string scriptPath = Path.Combine(tempDir, "install.ps1");

                ExtractEmbeddedResource("app_payload.zip", payloadPath);
                ExtractEmbeddedResource("install.ps1", scriptPath);

                var psi = new ProcessStartInfo
                {
                    FileName = "powershell.exe",
                    Arguments = string.Format("-NoProfile -ExecutionPolicy Bypass -File \"{0}\" -Silent", scriptPath),
                    WorkingDirectory = tempDir,
                    UseShellExecute = false,
                    CreateNoWindow = true,
                    RedirectStandardError = true,
                    RedirectStandardOutput = true
                };

                using (Process proc = Process.Start(psi))
                {
                    string stderr = proc.StandardError.ReadToEnd();
                    proc.WaitForExit();
                    if (proc.ExitCode != 0)
                    {
                        errorMessage = string.IsNullOrWhiteSpace(stderr)
                            ? "Error de instalación (código " + proc.ExitCode + ")."
                            : stderr.Trim();
                        return false;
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
                    // Ignorar limpieza temporal bloqueada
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
            ClientSize = new Size(520, 320);
            BackColor = Color.White;
            Font = new Font("Segoe UI", 9.5f);

            try
            {
                Icon = Icon.ExtractAssociatedIcon(Application.ExecutablePath);
            }
            catch
            {
                // Ignorar si no hay icono
            }

            string installDir = Path.Combine(
                Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),
                "Programs",
                "GestorDocumentalIA"
            );
            string docsDir = Path.Combine(
                Environment.GetFolderPath(Environment.SpecialFolder.MyDocuments),
                "GestorDocumentalIA"
            );

            var headerPanel = new Panel
            {
                Dock = DockStyle.Top,
                Height = 74,
                BackColor = Color.FromArgb(37, 99, 235)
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
                Text = "Instalación local-first autocontenida (v1.0.0) — Sin requisitos previos",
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
                    "• Accesos directos: Escritorio y Menú Inicio (sin requerir Node.js)",
                ForeColor = Color.FromArgb(51, 65, 85),
                Location = new Point(24, 92),
                Size = new Size(472, 102)
            };

            _statusLabel = new Label
            {
                Text = "Listo para instalar.",
                ForeColor = Color.FromArgb(30, 64, 175),
                Location = new Point(24, 200),
                Size = new Size(472, 22)
            };

            _progressBar = new ProgressBar
            {
                Location = new Point(24, 225),
                Size = new Size(472, 18),
                Style = ProgressBarStyle.Continuous,
                Value = 0
            };

            _launchCheck = new CheckBox
            {
                Text = "Abrir Gestor Documental IA al finalizar",
                Checked = true,
                AutoSize = true,
                Location = new Point(24, 258),
                Visible = false
            };

            _installBtn = new Button
            {
                Text = "Instalar ahora",
                BackColor = Color.FromArgb(37, 99, 235),
                ForeColor = Color.White,
                FlatStyle = FlatStyle.Flat,
                Size = new Size(132, 34),
                Location = new Point(268, 266)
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
                Location = new Point(408, 266)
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
                    string vbsPath = Path.Combine(
                        Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),
                        "Programs",
                        "GestorDocumentalIA",
                        "Gestor_Documental_IA.vbs"
                    );
                    if (File.Exists(vbsPath))
                    {
                        Process.Start(new ProcessStartInfo
                        {
                            FileName = "wscript.exe",
                            Arguments = "\"" + vbsPath + "\"",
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
            _statusLabel.Text = "Instalando archivos y configurando accesos directos...";

            string error = string.Empty;
            bool ok = await Task.Run(() => Program.RunInstallScript(false, out error));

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
                _installBtn.Location = new Point(364, 266);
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
