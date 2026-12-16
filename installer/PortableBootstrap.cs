using System;
using System.Diagnostics;
using System.Drawing;
using System.IO;
using System.IO.Compression;
using System.Reflection;
using System.Text;
using System.Threading.Tasks;
using System.Windows.Forms;

namespace GestorDocumentalStandalone
{
    internal static class Program
    {
        [STAThread]
        private static int Main(string[] args)
        {
            bool portableHere = false;
            bool extractOnly = false;
            string customRuntimeRoot = Environment.GetEnvironmentVariable("GDIA_RUNTIME_DIR");

            for (int i = 0; i < args.Length; i++)
            {
                string norm = (args[i] ?? string.Empty).Trim().ToLowerInvariant();
                if (norm == "--portable-here" || norm == "/portable")
                {
                    portableHere = true;
                }
                else if (norm == "--extract-only" || norm == "/extract-only")
                {
                    extractOnly = true;
                }
                else if ((norm == "--runtime-dir" || norm == "/runtime-dir") && i + 1 < args.Length)
                {
                    customRuntimeRoot = args[++i];
                }
            }

            try
            {
                string buildId = ReadEmbeddedText("build_id.txt").Trim();
                if (string.IsNullOrWhiteSpace(buildId))
                {
                    buildId = "v1";
                }

                string runtimeRoot = ResolveRuntimeRoot(customRuntimeRoot);
                string runtimeDir = Path.Combine(runtimeRoot, "runtime_" + buildId);
                string readyMarker = Path.Combine(runtimeDir, ".ready");
                string nodeExe = Path.Combine(runtimeDir, "node.exe");
                string mainScript = Path.Combine(runtimeDir, "server", "desktop-main.js");

                bool needsExtract = !File.Exists(readyMarker) || !File.Exists(nodeExe) || !File.Exists(mainScript);

                if (needsExtract)
                {
                    if (extractOnly)
                    {
                        ExtractRuntime(runtimeRoot, runtimeDir, readyMarker);
                        return 0;
                    }

                    Application.EnableVisualStyles();
                    Application.SetCompatibleTextRenderingDefault(false);
                    using (var splash = new SplashForm(runtimeRoot, runtimeDir, readyMarker))
                    {
                        Application.Run(splash);
                        if (!splash.Succeeded)
                        {
                            if (!string.IsNullOrWhiteSpace(splash.ErrorMessage))
                            {
                                MessageBox.Show(
                                    "Error al preparar Gestor Documental con Agente IA:\n\n" + splash.ErrorMessage,
                                    "Gestor Documental con Agente IA",
                                    MessageBoxButtons.OK,
                                    MessageBoxIcon.Error
                                );
                            }
                            return 1;
                        }
                    }
                }

                if (extractOnly)
                {
                    return 0;
                }

                LaunchApp(runtimeDir, portableHere);
                return 0;
            }
            catch (Exception ex)
            {
                if (extractOnly)
                {
                    Console.Error.WriteLine(ex.ToString());
                }
                else
                {
                    MessageBox.Show(
                        "No se pudo iniciar Gestor Documental con Agente IA:\n\n" + ex.Message,
                        "Error al iniciar",
                        MessageBoxButtons.OK,
                        MessageBoxIcon.Error
                    );
                }
                return 1;
            }
        }

        private static bool IsDirectoryWritable(string dirPath)
        {
            try
            {
                Directory.CreateDirectory(dirPath);
                string probe = Path.Combine(dirPath, ".write_test_" + Guid.NewGuid().ToString("N").Substring(0, 6));
                File.WriteAllText(probe, "ok");
                File.Delete(probe);
                return true;
            }
            catch
            {
                return false;
            }
        }

        private static string ResolveRuntimeRoot(string customRuntimeRoot)
        {
            if (!string.IsNullOrWhiteSpace(customRuntimeRoot) && IsDirectoryWritable(customRuntimeRoot))
            {
                return customRuntimeRoot;
            }

            string localAppData = Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData);
            if (!string.IsNullOrWhiteSpace(localAppData))
            {
                string candidate = Path.Combine(localAppData, "GestorDocumentalIA", "standalone");
                if (IsDirectoryWritable(candidate))
                {
                    return candidate;
                }
            }

            string fallback = Path.Combine(Path.GetTempPath(), "GestorDocumentalIA_standalone");
            if (IsDirectoryWritable(fallback))
            {
                return fallback;
            }

            string exeDir = Path.GetDirectoryName(Application.ExecutablePath) ?? Environment.CurrentDirectory;
            string localFallback = Path.Combine(exeDir, ".gdia_runtime");
            Directory.CreateDirectory(localFallback);
            return localFallback;
        }

        internal static string ReadEmbeddedText(string resourceName)
        {
            Assembly asm = Assembly.GetExecutingAssembly();
            using (Stream stream = asm.GetManifestResourceStream(resourceName))
            {
                if (stream == null) return string.Empty;
                using (var reader = new StreamReader(stream, Encoding.UTF8))
                {
                    return reader.ReadToEnd();
                }
            }
        }

        internal static void ExtractRuntime(string runtimeRoot, string runtimeDir, string readyMarker)
        {
            Directory.CreateDirectory(runtimeRoot);

            string tempExtract = Path.Combine(runtimeRoot, "tmp_" + Guid.NewGuid().ToString("N").Substring(0, 8));
            string tempZip = Path.Combine(runtimeRoot, "payload_" + Guid.NewGuid().ToString("N").Substring(0, 8) + ".zip");

            try
            {
                Assembly asm = Assembly.GetExecutingAssembly();
                using (Stream stream = asm.GetManifestResourceStream("app_payload.zip"))
                {
                    if (stream == null)
                    {
                        throw new InvalidOperationException("El ejecutable no contiene el paquete interno (app_payload.zip).");
                    }
                    using (FileStream fs = File.Create(tempZip))
                    {
                        stream.CopyTo(fs);
                    }
                }

                Directory.CreateDirectory(tempExtract);
                ZipFile.ExtractToDirectory(tempZip, tempExtract);

                if (Directory.Exists(runtimeDir))
                {
                    try
                    {
                        Directory.Delete(runtimeDir, true);
                    }
                    catch
                    {
                        // Si algún archivo está bloqueado, copiar encima
                    }
                }

                if (!Directory.Exists(runtimeDir))
                {
                    Directory.Move(tempExtract, runtimeDir);
                }
                else
                {
                    CopyDirectory(tempExtract, runtimeDir);
                }

                File.WriteAllText(readyMarker, DateTime.UtcNow.ToString("O"), Encoding.UTF8);

                // Limpiar versiones previas no activas en segundo plano
                try
                {
                    foreach (string dir in Directory.GetDirectories(runtimeRoot, "runtime_*"))
                    {
                        if (!string.Equals(dir, runtimeDir, StringComparison.OrdinalIgnoreCase))
                        {
                            try { Directory.Delete(dir, true); } catch { }
                        }
                    }
                }
                catch { }
            }
            finally
            {
                try { if (File.Exists(tempZip)) File.Delete(tempZip); } catch { }
                try { if (Directory.Exists(tempExtract)) Directory.Delete(tempExtract, true); } catch { }
            }
        }

        private static void CopyDirectory(string sourceDir, string targetDir)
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
                CopyDirectory(subDir, dest);
            }
        }

        private static void LaunchApp(string runtimeDir, bool portableHere)
        {
            string exeDir = Path.GetDirectoryName(Application.ExecutablePath) ?? runtimeDir;
            bool adjacentPortable = portableHere || Directory.Exists(Path.Combine(exeDir, "Mis_Documentos"));

            string workspaceDir;
            string dataDir = null;

            if (adjacentPortable)
            {
                workspaceDir = Path.Combine(exeDir, "Mis_Documentos");
                dataDir = Path.Combine(exeDir, "datos_app");
            }
            else
            {
                string docsRoot = Environment.GetFolderPath(Environment.SpecialFolder.MyDocuments);
                if (string.IsNullOrWhiteSpace(docsRoot))
                {
                    docsRoot = Path.Combine(
                        Environment.GetFolderPath(Environment.SpecialFolder.UserProfile),
                        "Documents"
                    );
                }
                workspaceDir = Path.Combine(docsRoot, "GestorDocumentalIA");
            }

            if (!Directory.Exists(workspaceDir))
            {
                Directory.CreateDirectory(workspaceDir);
            }

            string nodeExe = Path.Combine(runtimeDir, "node.exe");
            string mainScript = Path.Combine(runtimeDir, "server", "desktop-main.js");

            var psi = new ProcessStartInfo
            {
                FileName = nodeExe,
                Arguments = "\"" + mainScript + "\"",
                WorkingDirectory = runtimeDir,
                UseShellExecute = false,
                CreateNoWindow = true,
                WindowStyle = ProcessWindowStyle.Hidden
            };

            psi.EnvironmentVariables["APP_WORKSPACE_DIR"] = workspaceDir;
            psi.EnvironmentVariables["APP_AUTO_SHUTDOWN"] = "1";
            if (!string.IsNullOrWhiteSpace(dataDir))
            {
                if (!Directory.Exists(dataDir))
                {
                    Directory.CreateDirectory(dataDir);
                }
                psi.EnvironmentVariables["APP_DATA_DIR"] = dataDir;
            }

            string adjacentModels = Path.Combine(exeDir, "models");
            string runtimeModels = Path.Combine(runtimeDir, "models");
            if (Directory.Exists(adjacentModels))
            {
                psi.EnvironmentVariables["APP_BUNDLED_MODELS_DIR"] = adjacentModels;
            }
            else if (Directory.Exists(runtimeModels))
            {
                psi.EnvironmentVariables["APP_BUNDLED_MODELS_DIR"] = runtimeModels;
            }

            Process.Start(psi);
        }
    }

    internal sealed class SplashForm : Form
    {
        private readonly string _runtimeRoot;
        private readonly string _runtimeDir;
        private readonly string _readyMarker;

        public bool Succeeded { get; private set; }
        public string ErrorMessage { get; private set; }

        public SplashForm(string runtimeRoot, string runtimeDir, string readyMarker)
        {
            _runtimeRoot = runtimeRoot;
            _runtimeDir = runtimeDir;
            _readyMarker = readyMarker;

            Text = "Gestor Documental con Agente IA";
            FormBorderStyle = FormBorderStyle.FixedDialog;
            ControlBox = false;
            StartPosition = FormStartPosition.CenterScreen;
            ClientSize = new Size(440, 148);
            BackColor = Color.White;
            Font = new Font("Segoe UI", 9.5f);

            try
            {
                Icon = Icon.ExtractAssociatedIcon(Application.ExecutablePath);
            }
            catch { }

            var header = new Panel
            {
                Dock = DockStyle.Top,
                Height = 56,
                BackColor = Color.FromArgb(35, 56, 109)
            };

            var title = new Label
            {
                Text = "Gestor Documental con Agente IA",
                ForeColor = Color.White,
                Font = new Font("Segoe UI", 12.5f, FontStyle.Bold),
                AutoSize = true,
                Location = new Point(20, 15)
            };
            header.Controls.Add(title);

            var status = new Label
            {
                Text = "Preparando entorno autocontenido por primera vez (solo toma unos segundos)...",
                ForeColor = Color.FromArgb(51, 65, 85),
                Location = new Point(20, 74),
                Size = new Size(400, 34)
            };

            var bar = new ProgressBar
            {
                Location = new Point(20, 112),
                Size = new Size(400, 16),
                Style = ProgressBarStyle.Marquee,
                MarqueeAnimationSpeed = 28
            };

            Controls.Add(header);
            Controls.Add(status);
            Controls.Add(bar);

            Shown += async (s, e) =>
            {
                try
                {
                    await Task.Run(() => Program.ExtractRuntime(_runtimeRoot, _runtimeDir, _readyMarker));
                    Succeeded = true;
                }
                catch (Exception ex)
                {
                    Succeeded = false;
                    ErrorMessage = ex.Message;
                }
                finally
                {
                    Close();
                }
            };
        }
    }
}
