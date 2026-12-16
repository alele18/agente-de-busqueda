using System;
using System.Diagnostics;
using System.IO;
using System.Windows.Forms;

namespace GestorDocumentalLauncher
{
    internal static class Program
    {
        [STAThread]
        private static int Main(string[] args)
        {
            try
            {
                string baseDir = AppDomain.CurrentDomain.BaseDirectory.TrimEnd('\\', '/');
                string nodeExe = Path.Combine(baseDir, "node.exe");
                string mainScript = Path.Combine(baseDir, "server", "desktop-main.js");

                if (!File.Exists(nodeExe))
                {
                    MessageBox.Show(
                        "No se encontró el motor incluido (node.exe) en:\n" + baseDir +
                        "\n\nReinstala la aplicación o vuelve a extraer el paquete completo.",
                        "Gestor Documental con Agente IA",
                        MessageBoxButtons.OK,
                        MessageBoxIcon.Error
                    );
                    return 1;
                }

                if (!File.Exists(mainScript))
                {
                    MessageBox.Show(
                        "No se encontró el servidor principal (server\\desktop-main.js) en:\n" + baseDir,
                        "Gestor Documental con Agente IA",
                        MessageBoxButtons.OK,
                        MessageBoxIcon.Error
                    );
                    return 1;
                }

                bool portableMode = File.Exists(Path.Combine(baseDir, "portable.marker"))
                    || Directory.Exists(Path.Combine(baseDir, "Mis_Documentos"));

                string workspaceDir;
                string dataDir = null;

                if (portableMode)
                {
                    workspaceDir = Path.Combine(baseDir, "Mis_Documentos");
                    dataDir = Path.Combine(baseDir, "datos_app");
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

                var psi = new ProcessStartInfo
                {
                    FileName = nodeExe,
                    Arguments = "\"" + mainScript + "\"",
                    WorkingDirectory = baseDir,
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

                string bundledModels = Path.Combine(baseDir, "models");
                if (Directory.Exists(bundledModels))
                {
                    psi.EnvironmentVariables["APP_BUNDLED_MODELS_DIR"] = bundledModels;
                }

                Process.Start(psi);
                return 0;
            }
            catch (Exception ex)
            {
                MessageBox.Show(
                    "No se pudo iniciar Gestor Documental con Agente IA:\n\n" + ex.Message,
                    "Error al iniciar",
                    MessageBoxButtons.OK,
                    MessageBoxIcon.Error
                );
                return 1;
            }
        }
    }
}
