using System;
using System.Diagnostics;
using System.Drawing;
using System.IO;
using System.Windows.Forms;
using Microsoft.Win32;

namespace StarfallVortex.Uninstall
{
    internal static class Program
    {
        internal const string RegKey = @"Software\Microsoft\Windows\CurrentVersion\Uninstall\StarfallVortex";

        [STAThread]
        private static void Main(string[] args)
        {
            bool worker = Has(args, "/WORKER");
            bool silent = Has(args, "/S");
            bool deleteData = Has(args, "/DELDATA");
            string dir = Value(args, "/DIR");
            if (string.IsNullOrEmpty(dir)) dir = Path.GetDirectoryName(Application.ExecutablePath);

            if (worker)
            {
                Remove(dir, deleteData);
                SelfDelete();
                return;
            }

            if (silent)
            {
                SpawnWorker(dir, deleteData);
                return;
            }

            Application.EnableVisualStyles();
            Application.SetCompatibleTextRenderingDefault(false);
            Application.Run(new UninstallForm(dir));
        }

        internal static void SpawnWorker(string dir, bool deleteData)
        {
            string self = Application.ExecutablePath;
            string temp = Path.Combine(
                Path.GetTempPath(),
                "sv-uninstall-" + Guid.NewGuid().ToString("N") + ".exe");

            File.Copy(self, temp, true);

            string arguments = "/WORKER /S /DIR \"" + dir + "\"" + (deleteData ? " /DELDATA" : "");
            ProcessStartInfo psi = new ProcessStartInfo(temp, arguments);
            psi.UseShellExecute = false;
            psi.WorkingDirectory = Path.GetTempPath();
            Process.Start(psi);
            Application.Exit();
        }

        internal static void Remove(string dir, bool deleteData)
        {
            System.Threading.Thread.Sleep(700);
            KillRunning();

            try { Registry.CurrentUser.DeleteSubKeyTree(RegKey, false); }
            catch (Exception) { /* 键可能不存在 */ }

            string desktop = Environment.GetFolderPath(Environment.SpecialFolder.DesktopDirectory);
            string programs = Environment.GetFolderPath(Environment.SpecialFolder.Programs);
            SafeDelete(Path.Combine(desktop, "Starfall Vortex.lnk"));
            SafeDelete(Path.Combine(programs, "Starfall Vortex.lnk"));
            SafeDelete(Path.Combine(programs, "卸载 Starfall Vortex.lnk"));

            if (!string.IsNullOrEmpty(dir) && Directory.Exists(dir))
            {
                try
                {
                    Directory.Delete(dir, true);
                }
                catch (Exception)
                {
                    // 个别文件被占用时逐个删除后再试
                    try
                    {
                        string[] files = Directory.GetFiles(dir, "*", SearchOption.AllDirectories);
                        for (int i = 0; i < files.Length; i++) SafeDelete(files[i]);
                        Directory.Delete(dir, true);
                    }
                    catch (Exception) { /* 留给用户手动清理 */ }
                }
            }

            if (deleteData)
            {
                string data = Path.Combine(
                    Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),
                    "StarfallVortex");
                try
                {
                    if (Directory.Exists(data)) Directory.Delete(data, true);
                }
                catch (Exception) { /* 忽略 */ }
            }
        }

        private static void KillRunning()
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

        private static void SafeDelete(string path)
        {
            try
            {
                if (File.Exists(path)) File.Delete(path);
            }
            catch (Exception) { /* 忽略 */ }
        }

        private static void SelfDelete()
        {
            string exe = Application.ExecutablePath;
            string tempRoot = Path.GetTempPath();
            // 只清理临时副本，避免误删安装目录里的卸载程序
            if (!exe.StartsWith(tempRoot, StringComparison.OrdinalIgnoreCase)) return;

            string command = "/c ping -n 2 127.0.0.1 >nul & del /f /q \"" + exe + "\"";
            ProcessStartInfo psi = new ProcessStartInfo("cmd.exe", command);
            psi.UseShellExecute = false;
            psi.CreateNoWindow = true;
            psi.WindowStyle = ProcessWindowStyle.Hidden;
            try { Process.Start(psi); }
            catch (Exception) { /* 临时文件残留无害 */ }
        }

        internal static bool Has(string[] args, string flag)
        {
            if (args == null) return false;
            for (int i = 0; i < args.Length; i++)
            {
                if (string.Equals(args[i], flag, StringComparison.OrdinalIgnoreCase)) return true;
            }
            return false;
        }

        internal static string Value(string[] args, string flag)
        {
            if (args == null) return null;
            for (int i = 0; i < args.Length - 1; i++)
            {
                if (string.Equals(args[i], flag, StringComparison.OrdinalIgnoreCase)) return args[i + 1];
            }
            return null;
        }
    }

    internal sealed class UninstallForm : Form
    {
        private readonly string installDir;
        private readonly CheckBox dataBox;

        public UninstallForm(string dir)
        {
            installDir = dir;
            Text = "卸载 Starfall Vortex";
            ClientSize = new Size(480, 262);
            FormBorderStyle = FormBorderStyle.FixedDialog;
            MaximizeBox = false;
            MinimizeBox = false;
            StartPosition = FormStartPosition.CenterScreen;
            Font = new Font("Microsoft YaHei UI", 9F);
            try { Icon = Icon.ExtractAssociatedIcon(Application.ExecutablePath); }
            catch (Exception) { /* 默认图标 */ }

            Label title = new Label();
            title.Text = "卸载 Starfall Vortex";
            title.Font = new Font("Microsoft YaHei UI", 16F, FontStyle.Bold);
            title.SetBounds(26, 22, 420, 34);
            Controls.Add(title);

            Label message = new Label();
            message.Text = "将从下面的位置移除程序文件、快捷方式和卸载信息：";
            message.SetBounds(30, 66, 420, 20);
            Controls.Add(message);

            Label path = new Label();
            path.Text = installDir;
            path.ForeColor = Color.DimGray;
            path.AutoEllipsis = true;
            path.SetBounds(30, 88, 420, 20);
            Controls.Add(path);

            dataBox = new CheckBox();
            dataBox.Text = "同时删除成绩与设置（不可恢复）";
            dataBox.SetBounds(30, 128, 420, 24);
            Controls.Add(dataBox);

            Label hint = new Label();
            hint.Text = "保留成绩时，下次安装可继续使用原有最佳记录。";
            hint.ForeColor = Color.DimGray;
            hint.SetBounds(30, 156, 420, 20);
            Controls.Add(hint);

            Button uninstall = new Button();
            uninstall.Text = "卸载";
            uninstall.SetBounds(238, 202, 110, 34);
            uninstall.Click += OnUninstall;
            Controls.Add(uninstall);

            Button cancel = new Button();
            cancel.Text = "取消";
            cancel.SetBounds(358, 202, 96, 34);
            cancel.Click += delegate { Close(); };
            Controls.Add(cancel);

            AcceptButton = uninstall;
            CancelButton = cancel;
        }

        private void OnUninstall(object sender, EventArgs e)
        {
            try
            {
                Program.SpawnWorker(installDir, dataBox.Checked);
            }
            catch (Exception ex)
            {
                MessageBox.Show(this, "卸载失败：\n" + ex.Message, "错误", MessageBoxButtons.OK, MessageBoxIcon.Error);
            }
        }
    }
}
