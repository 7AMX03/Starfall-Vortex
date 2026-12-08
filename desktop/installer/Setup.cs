using System;
using System.Diagnostics;
using System.Drawing;
using System.IO;
using System.Reflection;
using System.Runtime.InteropServices;
using System.Text;
using System.Windows.Forms;
using Microsoft.Win32;

namespace StarfallVortex.Setup
{
    internal static class Program
    {
        internal const string AppName = "Starfall Vortex";
        internal const string AppVersion = "1.0.0";
        internal const string RegKey = @"Software\Microsoft\Windows\CurrentVersion\Uninstall\StarfallVortex";

        [STAThread]
        private static void Main(string[] args)
        {
            if (HasFlag(args, "/S"))
            {
                try
                {
                    Installer.Install(Installer.DefaultDir(), true, false, true, null);
                    Environment.Exit(0);
                }
                catch (Exception ex)
                {
                    Console.Error.WriteLine(ex.Message);
                    Environment.Exit(1);
                }
            }

            Application.EnableVisualStyles();
            Application.SetCompatibleTextRenderingDefault(false);
            Application.Run(new SetupForm());
        }

        internal static bool HasFlag(string[] args, string flag)
        {
            if (args == null) return false;
            for (int i = 0; i < args.Length; i++)
            {
                if (string.Equals(args[i], flag, StringComparison.OrdinalIgnoreCase)) return true;
            }
            return false;
        }
    }

    internal static class Installer
    {
        // 安装包内嵌的文件全部以 ASCII 资源名（res_0001.bin…）存放，
        // 真实安装路径记录在 app.payload.txt 里，一行一条「资源名<TAB>相对路径」。
        // 这样做是因为 csc 的 /resource 不接受非 ASCII 资源名（曲库目录含日文/中文）。
        private const string ManifestResource = "app.payload.txt";

        internal static string DefaultDir()
        {
            return Path.Combine(
                Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),
                "Programs", "StarfallVortex");
        }

        internal static string ExePath(string dir)
        {
            return Path.Combine(dir, "StarfallVortex.exe");
        }

        internal static void Install(string dir, bool desktopShortcut, bool launch, bool quiet, Action<string> report)
        {
            if (string.IsNullOrEmpty(dir) || !Path.IsPathRooted(dir))
                throw new InvalidOperationException("安装路径无效。");

            if (report != null) report("正在关闭已运行的 Starfall Vortex…");
            KillRunning();

            if (report != null) report("正在创建安装目录…");
            Directory.CreateDirectory(dir);

            if (report != null) report("正在释放程序文件…");
            ExtractPayload(dir);

            if (report != null) report("正在创建快捷方式…");
            CreateStartMenuShortcuts(dir);
            if (desktopShortcut)
            {
                CreateShortcut(
                    Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.DesktopDirectory), "Starfall Vortex.lnk"),
                    ExePath(dir), dir, ExePath(dir) + ",0", "Starfall Vortex · 四键下落式音游");
            }

            if (report != null) report("正在写入卸载信息…");
            WriteUninstallEntry(dir);

            if (launch) Launch(dir);
        }

        internal static void Launch(string dir)
        {
            ProcessStartInfo psi = new ProcessStartInfo(ExePath(dir));
            psi.WorkingDirectory = dir;
            Process.Start(psi);
        }

        private static void ExtractPayload(string dir)
        {
            Assembly asm = Assembly.GetExecutingAssembly();

            using (Stream mf = asm.GetManifestResourceStream(ManifestResource))
            {
                if (mf == null)
                    throw new InvalidOperationException("安装包不完整，缺少文件清单。");

                using (StreamReader reader = new StreamReader(mf, Encoding.UTF8))
                {
                    string line;
                    while ((line = reader.ReadLine()) != null)
                    {
                        line = line.Trim();
                        if (line.Length == 0) continue;

                        int tab = line.IndexOf('\t');
                        if (tab <= 0) continue;

                        string resName = line.Substring(0, tab).Trim();
                        string relPath = line.Substring(tab + 1).Trim();

                        using (Stream src = asm.GetManifestResourceStream("app." + resName))
                        {
                            if (src == null)
                                throw new InvalidOperationException("安装包不完整，缺少资源：" + resName);

                            string target = Path.Combine(dir, relPath.Replace('/', Path.DirectorySeparatorChar));
                            string parent = Path.GetDirectoryName(target);
                            if (!string.IsNullOrEmpty(parent)) Directory.CreateDirectory(parent);

                            using (FileStream dst = new FileStream(target, FileMode.Create, FileAccess.Write, FileShare.None))
                            {
                                src.CopyTo(dst);
                            }
                        }
                    }
                }
            }
        }

        private static void CreateStartMenuShortcuts(string dir)
        {
            string programs = Environment.GetFolderPath(Environment.SpecialFolder.Programs);
            CreateShortcut(
                Path.Combine(programs, "Starfall Vortex.lnk"),
                ExePath(dir), dir, ExePath(dir) + ",0", "Starfall Vortex · 四键下落式音游");
            CreateShortcut(
                Path.Combine(programs, "卸载 Starfall Vortex.lnk"),
                Path.Combine(dir, "Uninstall.exe"), dir, ExePath(dir) + ",0", "卸载 Starfall Vortex");
        }

        internal static void CreateShortcut(string linkPath, string target, string workDir, string icon, string description)
        {
            Type shellType = Type.GetTypeFromProgID("WScript.Shell");
            if (shellType == null) throw new InvalidOperationException("系统不支持创建快捷方式。");

            object shell = Activator.CreateInstance(shellType);
            object link = shellType.InvokeMember("CreateShortcut", BindingFlags.InvokeMethod, null, shell, new object[] { linkPath });
            Type linkType = link.GetType();
            linkType.InvokeMember("TargetPath", BindingFlags.SetProperty, null, link, new object[] { target });
            linkType.InvokeMember("WorkingDirectory", BindingFlags.SetProperty, null, link, new object[] { workDir });
            linkType.InvokeMember("IconLocation", BindingFlags.SetProperty, null, link, new object[] { icon });
            linkType.InvokeMember("Description", BindingFlags.SetProperty, null, link, new object[] { description });
            linkType.InvokeMember("Save", BindingFlags.InvokeMethod, null, link, null);

            Marshal.ReleaseComObject(link);
            Marshal.ReleaseComObject(shell);
        }

        private static void WriteUninstallEntry(string dir)
        {
            long bytes = 0;
            string[] files = Directory.GetFiles(dir, "*", SearchOption.AllDirectories);
            for (int i = 0; i < files.Length; i++)
            {
                try { bytes += new FileInfo(files[i]).Length; }
                catch (Exception) { /* 忽略无法读取的文件 */ }
            }

            string uninstall = Path.Combine(dir, "Uninstall.exe");
            using (RegistryKey key = Registry.CurrentUser.CreateSubKey(Program.RegKey))
            {
                key.SetValue("DisplayName", Program.AppName);
                key.SetValue("DisplayVersion", Program.AppVersion);
                key.SetValue("Publisher", Program.AppName);
                key.SetValue("DisplayIcon", ExePath(dir) + ",0");
                key.SetValue("InstallLocation", dir);
                key.SetValue("UninstallString", "\"" + uninstall + "\"");
                key.SetValue("QuietUninstallString", "\"" + uninstall + "\" /S");
                key.SetValue("NoModify", 1, RegistryValueKind.DWord);
                key.SetValue("NoRepair", 1, RegistryValueKind.DWord);
                key.SetValue("EstimatedSize", (int)Math.Max(1, bytes / 1024), RegistryValueKind.DWord);
            }
        }

        internal static void KillRunning()
        {
            Process[] list = Process.GetProcessesByName("StarfallVortex");
            for (int i = 0; i < list.Length; i++)
            {
                try
                {
                    list[i].Kill();
                    list[i].WaitForExit(3000);
                }
                catch (Exception) { /* 进程可能已退出 */ }
                finally { list[i].Dispose(); }
            }
        }
    }

    internal sealed class SetupForm : Form
    {
        private readonly TextBox pathBox;
        private readonly CheckBox desktopBox;
        private readonly CheckBox launchBox;
        private readonly ProgressBar progress;
        private readonly Label status;
        private readonly Button installButton;
        private readonly Button cancelButton;

        public SetupForm()
        {
            Text = "Starfall Vortex 安装程序";
            ClientSize = new Size(560, 350);
            FormBorderStyle = FormBorderStyle.FixedDialog;
            MaximizeBox = false;
            MinimizeBox = false;
            StartPosition = FormStartPosition.CenterScreen;
            Font = new Font("Microsoft YaHei UI", 9F);
            try { Icon = Icon.ExtractAssociatedIcon(Application.ExecutablePath); }
            catch (Exception) { /* 使用默认图标 */ }

            Label title = new Label();
            title.Text = "Starfall Vortex";
            title.Font = new Font("Microsoft YaHei UI", 20F, FontStyle.Bold);
            title.SetBounds(26, 20, 500, 42);
            Controls.Add(title);

            Label subtitle = new Label();
            subtitle.Text = "4K 下落式音游 · 安装程序   " + Program.AppVersion;
            subtitle.ForeColor = Color.DimGray;
            subtitle.SetBounds(30, 64, 500, 22);
            Controls.Add(subtitle);

            Label pathLabel = new Label();
            pathLabel.Text = "安装位置";
            pathLabel.SetBounds(30, 104, 200, 20);
            Controls.Add(pathLabel);

            pathBox = new TextBox();
            pathBox.SetBounds(30, 126, 410, 26);
            pathBox.Text = Installer.DefaultDir();
            Controls.Add(pathBox);

            Button browse = new Button();
            browse.Text = "浏览…";
            browse.SetBounds(448, 124, 82, 28);
            browse.Click += OnBrowse;
            Controls.Add(browse);

            desktopBox = new CheckBox();
            desktopBox.Text = "创建桌面快捷方式";
            desktopBox.Checked = true;
            desktopBox.SetBounds(30, 172, 300, 24);
            Controls.Add(desktopBox);

            launchBox = new CheckBox();
            launchBox.Text = "安装完成后立即启动";
            launchBox.Checked = true;
            launchBox.SetBounds(30, 200, 300, 24);
            Controls.Add(launchBox);

            progress = new ProgressBar();
            progress.SetBounds(30, 240, 500, 8);
            progress.Minimum = 0;
            progress.Maximum = 100;
            Controls.Add(progress);

            status = new Label();
            status.Text = "准备就绪";
            status.ForeColor = Color.DimGray;
            status.SetBounds(30, 254, 500, 20);
            Controls.Add(status);

            installButton = new Button();
            installButton.Text = "安装";
            installButton.SetBounds(300, 292, 110, 34);
            installButton.Click += OnInstall;
            Controls.Add(installButton);

            cancelButton = new Button();
            cancelButton.Text = "取消";
            cancelButton.SetBounds(420, 292, 110, 34);
            cancelButton.Click += delegate { Close(); };
            Controls.Add(cancelButton);

            AcceptButton = installButton;
            CancelButton = cancelButton;
        }

        private void OnBrowse(object sender, EventArgs e)
        {
            using (FolderBrowserDialog dialog = new FolderBrowserDialog())
            {
                dialog.Description = "选择 Starfall Vortex 的安装位置";
                dialog.SelectedPath = pathBox.Text;
                dialog.ShowNewFolderButton = true;
                if (dialog.ShowDialog(this) == DialogResult.OK)
                {
                    pathBox.Text = Path.Combine(dialog.SelectedPath, "StarfallVortex");
                }
            }
        }

        private void OnInstall(object sender, EventArgs e)
        {
            string dir = pathBox.Text.Trim();
            if (dir.Length == 0 || !Path.IsPathRooted(dir))
            {
                MessageBox.Show(this, "请填写完整的安装路径。", "提示", MessageBoxButtons.OK, MessageBoxIcon.Warning);
                return;
            }

            installButton.Enabled = false;
            cancelButton.Enabled = false;
            pathBox.Enabled = false;
            desktopBox.Enabled = false;
            launchBox.Enabled = false;

            try
            {
                Installer.Install(dir, desktopBox.Checked, false, false, Report);
                progress.Value = 100;
                status.Text = "安装完成";
                if (launchBox.Checked) Installer.Launch(dir);
                MessageBox.Show(
                    this,
                    "Starfall Vortex 已安装到：\n" + dir + "\n\n可以在「设置 → 应用 → 已安装的应用」中卸载。",
                    "安装完成",
                    MessageBoxButtons.OK,
                    MessageBoxIcon.Information);
                Close();
            }
            catch (Exception ex)
            {
                MessageBox.Show(this, "安装失败：\n" + ex.Message, "错误", MessageBoxButtons.OK, MessageBoxIcon.Error);
                installButton.Enabled = true;
                cancelButton.Enabled = true;
                pathBox.Enabled = true;
                desktopBox.Enabled = true;
                launchBox.Enabled = true;
                progress.Value = 0;
                status.Text = "安装失败";
            }
        }

        private void Report(string text)
        {
            status.Text = text;
            status.Refresh();
            int next = progress.Value + 12;
            progress.Value = next > 90 ? 90 : next;
            Application.DoEvents();
        }
    }
}
