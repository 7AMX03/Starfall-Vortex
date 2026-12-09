using System;
using System.Collections.Generic;
using System.Drawing;
using System.IO;
using System.IO.Compression;
using System.Runtime.InteropServices;
using System.Text;
using System.Threading;
using System.Web.Script.Serialization;
using System.Windows.Forms;
using Microsoft.Web.WebView2.Core;
using Microsoft.Web.WebView2.WinForms;

namespace StarfallVortex
{
    internal static class Program
    {
        private static Mutex instanceMutex;

        [STAThread]
        private static void Main()
        {
            bool created;
            instanceMutex = new Mutex(true, "StarfallVortex.SingleInstance", out created);
            if (!created)
            {
                ActivateExisting();
                return;
            }

            Application.EnableVisualStyles();
            Application.SetCompatibleTextRenderingDefault(false);
            Application.Run(new GameForm());
        }

        // 第二个实例只把已打开的窗口提到前台，避免共用 WebView2 配置目录
        private static void ActivateExisting()
        {
            IntPtr handle = FindWindow(null, "Starfall Vortex");
            if (handle != IntPtr.Zero)
            {
                ShowWindow(handle, 9);
                SetForegroundWindow(handle);
            }
        }

        [DllImport("user32.dll", CharSet = CharSet.Unicode)]
        private static extern IntPtr FindWindow(string className, string windowName);

        [DllImport("user32.dll")]
        private static extern bool ShowWindow(IntPtr handle, int command);

        [DllImport("user32.dll")]
        private static extern bool SetForegroundWindow(IntPtr handle);
    }

    internal sealed class GameForm : Form, IMessageFilter
    {
        private const string HostName = "starfall.local";
        private readonly string appDir;
        private WebView2 view;
        private bool fullscreen;
        private DateTime lastFullscreenToggle;
        private Size windowedSize;

        public GameForm()
        {
            appDir = AppDomain.CurrentDomain.BaseDirectory;

            Rectangle area = Screen.PrimaryScreen.WorkingArea;
            int w = Math.Min(1600, Math.Max(900, (int)(area.Width * 0.9)));
            int h = Math.Min(1000, Math.Max(600, (int)(area.Height * 0.9)));
            windowedSize = new Size(Math.Min(w, area.Width), Math.Min(h, area.Height));

            Text = "Starfall Vortex";
            ClientSize = windowedSize;
            MinimumSize = new Size(720, 540);
            StartPosition = FormStartPosition.CenterScreen;
            BackColor = Color.Black;
            KeyPreview = true;
            ApplyIcon();
            Load += OnFormLoad;
            FormClosed += (s, e) => Application.RemoveMessageFilter(this);
            Application.AddMessageFilter(this);
        }

        // 标题栏 / 任务栏的图标。exe 的 /win32icon 只管文件图标，窗口读的是 Form.Icon，
        // 不设就会退回 WinForms 自带的默认图标。icon.ico 里含 16~256 共 7 个尺寸，系统按场景自取。
        private void ApplyIcon()
        {
            try
            {
                string ico = Path.Combine(appDir, "icon.ico");
                if (File.Exists(ico))
                {
                    // 显式取 32x32 那一帧：Form.Icon 只用一个 HICON 同时充当大/小图标，
                    // 用 256 帧会让标题栏 16x16 缩得很糊，32 帧缩一半正好。
                    Icon = new System.Drawing.Icon(ico, 32, 32);
                }
                else
                {
                    Icon = System.Drawing.Icon.ExtractAssociatedIcon(Application.ExecutablePath);
                }
            }
            catch
            {
                // 图标取不到不影响启动
            }
        }

        // 给安装目录本身设置文件夹图标：desktop.ini 放在 appDir 根目录，指向同目录的 icon.ico。
        // Windows 要求文件夹带 System 属性图标才生效，desktop.ini 自身要 Hidden|System。
        private void ApplySelfFolderIcon()
        {
            try
            {
                string ico = Path.Combine(appDir, "icon.ico");
                if (!File.Exists(ico)) return;

                string ini = Path.Combine(appDir, "desktop.ini");
                string iconLine = ico.Replace("\\", "\\\\");
                string content =
                    "[.ShellClassInfo]\r\n" +
                    "IconResource=" + iconLine + ",0\r\n" +
                    "[ViewState]\r\n" +
                    "Mode=\r\n" +
                    "VType=\r\n" +
                    "FolderType=Generic\r\n";

                // 只在内容变化时写，避免每次启动都改时间戳
                if (!File.Exists(ini) || File.ReadAllText(ini) != content)
                    File.WriteAllText(ini, content, Encoding.UTF8);

                File.SetAttributes(ini, FileAttributes.Hidden | FileAttributes.System);

                DirectoryInfo di = new DirectoryInfo(appDir);
                if ((di.Attributes & FileAttributes.System) == 0)
                    di.Attributes |= FileAttributes.System;
            }
            catch
            {
                // 图标是锦上添花，失败不影响启动
            }
        }

        private async void OnFormLoad(object sender, EventArgs e)
        {
            try
            {
                ApplySelfFolderIcon();

                string profile = Path.Combine(
                    Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),
                    "StarfallVortex", "WebView2");
                Directory.CreateDirectory(profile);

                // 禁用 HTTP 缓存，确保每次启动都加载最新的网页资源；
                // 允许无手势自动播放，选歌试听才能在启动时直接响。
                var options = new CoreWebView2EnvironmentOptions();
                options.AdditionalBrowserArguments =
                    "--disable-http-cache --autoplay-policy=no-user-gesture-required";
                CoreWebView2Environment env = await CoreWebView2Environment.CreateAsync(null, profile, options);

                view = new WebView2();
                view.Dock = DockStyle.Fill;
                view.DefaultBackgroundColor = Color.Black;
                Controls.Add(view);
                await view.EnsureCoreWebView2Async(env);

                CoreWebView2Settings settings = view.CoreWebView2.Settings;
                settings.AreDefaultContextMenusEnabled = false;
                settings.AreDevToolsEnabled = false;
                settings.IsStatusBarEnabled = false;
                settings.IsZoomControlEnabled = false;
                settings.AreBrowserAcceleratorKeysEnabled = false;
                settings.IsSwipeNavigationEnabled = false;

                // 用虚拟域名加载本地文件，避免 file:// 的存储与请求限制
                view.CoreWebView2.SetVirtualHostNameToFolderMapping(
                    HostName, appDir, CoreWebView2HostResourceAccessKind.Allow);

                // 网页侧「导入」按钮把 .mcz 以 base64 传进来
                view.CoreWebView2.WebMessageReceived += OnWebMessage;

                // 先扫描曲库目录，写一份文件清单给网页，新导入的曲目无需手改 index.json
                WriteAutoListing();

                // 用 index.html 的修改时间作为版本参数，双保险绕过旧缓存
                string version = File.GetLastWriteTimeUtc(Path.Combine(appDir, "index.html")).Ticks.ToString();
                view.CoreWebView2.Navigate("https://" + HostName + "/index.html?v=" + version);
                view.Focus();
            }
            catch (Exception ex)
            {
                MessageBox.Show(
                    "无法启动内嵌浏览器（WebView2 Runtime）。\n\n" + ex.Message,
                    "Starfall Vortex",
                    MessageBoxButtons.OK,
                    MessageBoxIcon.Error);
                Close();
            }
        }

        // 接收网页发来的 .mcz / .osz，解包到 musics/<曲名>/，再回一条结果
        private void OnWebMessage(object sender, CoreWebView2WebMessageReceivedEventArgs e)
        {
            JavaScriptSerializer ser = new JavaScriptSerializer();
            // 一个几 MB 的谱面包转 base64 能到 8MB+，默认 2MB 上限会直接抛错
            ser.MaxJsonLength = int.MaxValue;
            try
            {
                Dictionary<string, object> msg = ser.Deserialize<Dictionary<string, object>>(e.WebMessageAsJson);
                object typeObj;
                if (msg == null || !msg.TryGetValue("type", out typeObj)) return;
                string type = Convert.ToString(typeObj);

                // WebView2 会先吃掉 F11，网页里捕获后转发给宿主切换全屏
                if (string.Equals(type, "toggleFullscreen", StringComparison.OrdinalIgnoreCase))
                {
                    ToggleFullscreen();
                    return;
                }

                bool isHitSoundMessage =
                    string.Equals(type, "listHitSounds", StringComparison.OrdinalIgnoreCase) ||
                    string.Equals(type, "importHitSound", StringComparison.OrdinalIgnoreCase) ||
                    string.Equals(type, "renameHitSound", StringComparison.OrdinalIgnoreCase) ||
                    string.Equals(type, "deleteHitSound", StringComparison.OrdinalIgnoreCase);
                if (isHitSoundMessage)
                {
                    HandleHitSoundMessage(type, msg, ser);
                    return;
                }

                bool isOsz = string.Equals(type, "importOsz", StringComparison.OrdinalIgnoreCase);
                bool isCleanWaste = string.Equals(type, "cleanWaste", StringComparison.OrdinalIgnoreCase);
                bool isQueryWaste = string.Equals(type, "queryWaste", StringComparison.OrdinalIgnoreCase);
                bool isScanJunk = string.Equals(type, "scanJunk", StringComparison.OrdinalIgnoreCase);
                bool isMoveJunk = string.Equals(type, "moveJunkToWaste", StringComparison.OrdinalIgnoreCase);
                if (!isCleanWaste && !isQueryWaste && !isScanJunk && !isMoveJunk && !isOsz &&
                    !string.Equals(type, "importMcz", StringComparison.OrdinalIgnoreCase)) return;

                string wasteDir = Path.Combine(appDir, "waste");

                // 扫描无用文件：只返回白名单命中的候选，不移动任何东西
                if (isScanJunk)
                {
                    List<Dictionary<string, object>> found = ScanJunk();
                    Dictionary<string, object> reply = new Dictionary<string, object>();
                    reply["type"] = "junkScanDone";
                    reply["items"] = found;
                    view.CoreWebView2.PostWebMessageAsJson(ser.Serialize(reply));
                    return;
                }

                // 把勾选项移入 waste：逐项二次校验，移动而非删除
                if (isMoveJunk)
                {
                    object pathsObj = null;
                    if (!msg.TryGetValue("paths", out pathsObj) || pathsObj == null)
                    {
                        Dictionary<string, object> bad = new Dictionary<string, object> { { "type", "junkMoveDone" }, { "ok", false }, { "message", "没有选择任何项目" } };
                        view.CoreWebView2.PostWebMessageAsJson(ser.Serialize(bad));
                        return;
                    }

                    Directory.CreateDirectory(wasteDir);
                    int moved = 0;
                    long bytes = 0;
                    List<string> skipped = new List<string>();

                    System.Collections.IEnumerable arr = pathsObj as System.Collections.IEnumerable;
                    if (arr != null)
                    {
                        foreach (object raw in arr)
                        {
                            string rel = Convert.ToString(raw);
                            if (string.IsNullOrWhiteSpace(rel)) continue;

                            // 从网页拿到的是 { path, kind }，兼容只传字符串的情况
                            string kind = "file";
                            if (rel.StartsWith("{"))
                            {
                                try
                                {
                                    Dictionary<string, object> item = ser.Deserialize<Dictionary<string, object>>(rel);
                                    rel = Convert.ToString(item["path"]);
                                    kind = Convert.ToString(item["kind"]);
                                }
                                catch { skipped.Add(rel); continue; }
                            }

                            bool isDir = string.Equals(kind, "dir", StringComparison.OrdinalIgnoreCase);
                            if (!CanMoveToWaste(rel, isDir)) { skipped.Add(rel); continue; }

                            string src = Path.Combine(appDir, rel.Replace('/', Path.DirectorySeparatorChar));
                            if (!File.Exists(src) && !Directory.Exists(src)) { skipped.Add(rel); continue; }

                            try
                            {
                                string dest = Path.Combine(wasteDir, Path.GetFileName(rel.TrimEnd('/', '\\')));
                                int dup = 2;
                                while (File.Exists(dest) || Directory.Exists(dest))
                                {
                                    string stem = Path.GetFileNameWithoutExtension(dest);
                                    string ext = Path.GetExtension(dest);
                                    dest = Path.Combine(wasteDir, stem + " (" + dup + ")" + ext);
                                    dup++;
                                }

                                if (Directory.Exists(src))
                                {
                                    foreach (string f in Directory.GetFiles(src, "*", SearchOption.AllDirectories))
                                        bytes += new FileInfo(f).Length;
                                    Directory.Move(src, dest);
                                }
                                else
                                {
                                    bytes += new FileInfo(src).Length;
                                    File.Move(src, dest);
                                }
                                moved++;
                            }
                            catch { skipped.Add(rel); }
                        }
                    }

                    Dictionary<string, object> reply = new Dictionary<string, object>();
                    reply["type"] = "junkMoveDone";
                    reply["ok"] = moved > 0;
                    reply["moved"] = moved;
                    reply["bytes"] = bytes;
                    reply["skipped"] = skipped;
                    reply["message"] = moved > 0
                        ? "已移入 waste " + moved + " 项，释放 " + (bytes / 1024.0 / 1024.0).ToString("F1") + " MB"
                        : "没有可移动的项目";
                    view.CoreWebView2.PostWebMessageAsJson(ser.Serialize(reply));
                    return;
                }

                // 查询 waste 状态：只统计这个目录，不碰别处
                if (isQueryWaste)
                {
                    int wasteCount = 0;
                    long wasteBytes = 0;
                    if (Directory.Exists(wasteDir))
                    {
                        foreach (string file in Directory.GetFiles(wasteDir, "*", SearchOption.AllDirectories))
                        {
                            wasteBytes += new FileInfo(file).Length;
                            wasteCount++;
                        }
                    }
                    Dictionary<string, object> q = new Dictionary<string, object>();
                    q["type"] = "wasteInfo";
                    q["count"] = wasteCount;
                    q["bytes"] = wasteBytes;
                    view.CoreWebView2.PostWebMessageAsJson(ser.Serialize(q));
                    return;
                }

                // 清理 waste 文件夹：只删这个目录里的内容，绝不触碰 musics 或其他位置
                if (isCleanWaste)
                {
                    int deleted = 0;
                    long bytes = 0;
                    if (Directory.Exists(wasteDir))
                    {
                        foreach (string file in Directory.GetFiles(wasteDir, "*", SearchOption.AllDirectories))
                        {
                            FileInfo fi = new FileInfo(file);
                            bytes += fi.Length;
                            File.Delete(file);
                            deleted++;
                        }
                        foreach (string dir in Directory.GetDirectories(wasteDir, "*", SearchOption.AllDirectories))
                        {
                            if (Directory.Exists(dir)) Directory.Delete(dir);
                        }
                    }

                    Dictionary<string, object> reply = new Dictionary<string, object>();
                    reply["type"] = "cleanWasteDone";
                    reply["ok"] = true;
                    reply["deleted"] = deleted;
                    reply["bytes"] = bytes;
                    reply["message"] = deleted > 0
                        ? "已清理 " + deleted + " 个文件，释放 " + (bytes / 1024.0 / 1024.0).ToString("F1") + " MB"
                        : "没有需要清理的文件";
                    view.CoreWebView2.PostWebMessageAsJson(ser.Serialize(reply));
                    return;
                }

                string name = SanitizeFileName(Convert.ToString(msg["name"]));
                byte[] zipBytes = Convert.FromBase64String(Convert.ToString(msg["data"]));

                string songName = SanitizeFileName(Path.GetFileNameWithoutExtension(name));
                if (string.IsNullOrWhiteSpace(songName)) songName = "导入曲目";

                int count = 0;
                using (MemoryStream ms = new MemoryStream(zipBytes))
                using (ZipArchive zip = new ZipArchive(ms, ZipArchiveMode.Read))
                {
                    // .osz 用 .osu 里的 Title 当目录名，和 .mcz 的体验尽量一致
                    if (isOsz)
                    {
                        foreach (ZipArchiveEntry entry in zip.Entries)
                        {
                            if (!string.Equals(Path.GetExtension(entry.FullName), ".osu", StringComparison.OrdinalIgnoreCase)) continue;
                            using (StreamReader reader = new StreamReader(entry.Open(), Encoding.UTF8, true, 1024, true))
                            {
                                string title = ReadOsuTitle(reader.ReadToEnd());
                                if (!string.IsNullOrWhiteSpace(title)) songName = SanitizeFileName(title);
                            }
                            break;
                        }
                    }

                    string musics = Path.Combine(appDir, "musics");
                    Directory.CreateDirectory(musics);
                    string target = Path.Combine(musics, songName);
                    int n = 2;
                    while (Directory.Exists(target))
                    {
                        target = Path.Combine(musics, songName + " (" + n + ")");
                        n++;
                    }
                    Directory.CreateDirectory(target);

                    foreach (ZipArchiveEntry entry in zip.Entries)
                    {
                        string fileName = Path.GetFileName(entry.FullName);
                        if (string.IsNullOrEmpty(fileName) || fileName != SanitizeFileName(fileName)) continue;
                        string ext = Path.GetExtension(fileName).ToLowerInvariant();
                        if (Array.IndexOf(ImportedExts, ext) < 0) continue;

                        using (Stream src = entry.Open())
                        using (FileStream dst = File.Create(Path.Combine(target, fileName)))
                        {
                            src.CopyTo(dst);
                        }
                        count++;
                    }

                    if (count == 0)
                    {
                        Directory.Delete(target, true);
                        throw new Exception("压缩包里没有找到可导入的谱面或音轨");
                    }

                    // 立刻刷新清单，网页收到回执后重新 loadLibrary 就能看到
                    WriteAutoListing();

                    Dictionary<string, object> reply = new Dictionary<string, object>();
                    reply["type"] = "importDone";
                    reply["ok"] = true;
                    reply["message"] = "已导入「" + Path.GetFileName(target) + "」，共 " + count + " 个文件";
                    view.CoreWebView2.PostWebMessageAsJson(ser.Serialize(reply));
                }
            }
            catch (Exception ex)
            {
                Dictionary<string, object> reply = new Dictionary<string, object>();
                reply["type"] = "importDone";
                reply["ok"] = false;
                reply["message"] = ex.Message;
                try { view.CoreWebView2.PostWebMessageAsJson(ser.Serialize(reply)); }
                catch { /* 页面可能已经关了 */ }
            }
        }

        // ---------- 打击音管理 ----------
        private static readonly string[] HitSoundExts =
        {
            ".wav", ".mp3", ".ogg", ".m4a", ".flac", ".aac", ".opus"
        };

        private string HitsDir { get { return Path.Combine(appDir, "hitsounds"); } }
        private string HitManifestPath { get { return Path.Combine(HitsDir, "manifest.json"); } }

        private Dictionary<string, string> ReadHitManifest()
        {
            try
            {
                if (!File.Exists(HitManifestPath)) return new Dictionary<string, string>();
                JavaScriptSerializer ser = new JavaScriptSerializer();
                Dictionary<string, string> data = ser.Deserialize<Dictionary<string, string>>(
                    File.ReadAllText(HitManifestPath, Encoding.UTF8));
                return data ?? new Dictionary<string, string>();
            }
            catch { return new Dictionary<string, string>(); }
        }

        private void WriteHitManifest(Dictionary<string, string> data)
        {
            try
            {
                Directory.CreateDirectory(HitsDir);
                JavaScriptSerializer ser = new JavaScriptSerializer();
                File.WriteAllText(HitManifestPath, ser.Serialize(data), new UTF8Encoding(false));
            }
            catch { /* 清单写不进去也不影响音频文件本身 */ }
        }

        private static string MsgText(Dictionary<string, object> msg, string key)
        {
            object v;
            return msg != null && msg.TryGetValue(key, out v) && v != null ? Convert.ToString(v) : "";
        }

        private static string CleanHitName(string name)
        {
            if (string.IsNullOrWhiteSpace(name)) return "";
            StringBuilder sb = new StringBuilder();
            foreach (char c in name.Trim())
            {
                if (c < 0x20) continue;
                sb.Append(c);
                if (sb.Length >= 40) break;
            }
            return sb.ToString().Trim();
        }

        private string UniqueHitFile(string originalName)
        {
            string ext = Path.GetExtension(originalName).ToLowerInvariant();
            if (Array.IndexOf(HitSoundExts, ext) < 0) ext = ".wav";

            string stem = SanitizeFileName(Path.GetFileNameWithoutExtension(originalName));
            if (string.IsNullOrWhiteSpace(stem)) stem = "hit";
            if (stem.Length > 50) stem = stem.Substring(0, 50);
            if (string.Equals(stem, "default", StringComparison.OrdinalIgnoreCase)) stem = "default_hit";

            string file = stem + ext;
            int n = 2;
            while (File.Exists(Path.Combine(HitsDir, file)))
            {
                file = stem + " (" + n + ")" + ext;
                n++;
            }
            return file;
        }

        private List<Dictionary<string, object>> ScanHitSounds()
        {
            List<Dictionary<string, object>> items = new List<Dictionary<string, object>>();
            items.Add(new Dictionary<string, object> {
                { "file", "" }, { "name", "默认打击音" }, { "builtin", true }
            });

            Dictionary<string, string> manifest = ReadHitManifest();
            List<string> files = new List<string>();
            try
            {
                if (Directory.Exists(HitsDir)) files.AddRange(Directory.GetFiles(HitsDir));
            }
            catch { /* 忽略读取失败 */ }
            files.Sort(StringComparer.OrdinalIgnoreCase);

            foreach (string full in files)
            {
                string file = Path.GetFileName(full);
                string ext = Path.GetExtension(file).ToLowerInvariant();
                if (Array.IndexOf(HitSoundExts, ext) < 0) continue;

                string name;
                if (!manifest.TryGetValue(file, out name) || string.IsNullOrWhiteSpace(name))
                    name = Path.GetFileNameWithoutExtension(file);

                items.Add(new Dictionary<string, object> {
                    { "file", file }, { "name", name }, { "builtin", false }
                });
            }
            return items;
        }

        private void ReplyHitSounds(JavaScriptSerializer ser, string file, bool ok, string message)
        {
            Dictionary<string, object> reply = new Dictionary<string, object>();
            reply["type"] = "hitSoundList";
            reply["ok"] = ok;
            reply["items"] = ScanHitSounds();
            if (file != null) reply["file"] = file;
            if (!string.IsNullOrEmpty(message)) reply["message"] = message;
            view.CoreWebView2.PostWebMessageAsJson(ser.Serialize(reply));
        }

        private void HandleHitSoundMessage(string type, Dictionary<string, object> msg, JavaScriptSerializer ser)
        {
            try
            {
                Directory.CreateDirectory(HitsDir);

                if (string.Equals(type, "listHitSounds", StringComparison.OrdinalIgnoreCase))
                {
                    ReplyHitSounds(ser, null, true, null);
                    return;
                }

                Dictionary<string, string> manifest = ReadHitManifest();

                if (string.Equals(type, "importHitSound", StringComparison.OrdinalIgnoreCase))
                {
                    string original = MsgText(msg, "name");
                    string data = MsgText(msg, "data");
                    string ext = Path.GetExtension(original).ToLowerInvariant();
                    if (Array.IndexOf(HitSoundExts, ext) < 0)
                    {
                        ReplyHitSounds(ser, null, false, "不支持的音频格式");
                        return;
                    }
                    if (string.IsNullOrWhiteSpace(data))
                    {
                        ReplyHitSounds(ser, null, false, "没有收到音频数据");
                        return;
                    }

                    byte[] bytes = Convert.FromBase64String(data);
                    if (bytes.Length > 12 * 1024 * 1024)
                    {
                        ReplyHitSounds(ser, null, false, "音频文件太大（上限 12MB）");
                        return;
                    }

                    string file = UniqueHitFile(original);
                    File.WriteAllBytes(Path.Combine(HitsDir, file), bytes);

                    string name = CleanHitName(Path.GetFileNameWithoutExtension(original));
                    if (string.IsNullOrEmpty(name)) name = Path.GetFileNameWithoutExtension(file);
                    manifest[file] = name;
                    WriteHitManifest(manifest);

                    ReplyHitSounds(ser, file, true, "已导入打击音「" + name + "」");
                    return;
                }

                if (string.Equals(type, "renameHitSound", StringComparison.OrdinalIgnoreCase))
                {
                    string file = SanitizeFileName(Path.GetFileName(MsgText(msg, "file")));
                    string name = CleanHitName(MsgText(msg, "name"));
                    if (string.IsNullOrEmpty(file) || file == "." || file == ".." ||
                        !File.Exists(Path.Combine(HitsDir, file)))
                    {
                        ReplyHitSounds(ser, null, false, "打击音不存在");
                        return;
                    }
                    if (string.IsNullOrEmpty(name))
                    {
                        ReplyHitSounds(ser, null, false, "名字不能为空");
                        return;
                    }
                    manifest[file] = name;
                    WriteHitManifest(manifest);
                    ReplyHitSounds(ser, null, true, "已重命名为「" + name + "」");
                    return;
                }

                if (string.Equals(type, "deleteHitSound", StringComparison.OrdinalIgnoreCase))
                {
                    string file = SanitizeFileName(Path.GetFileName(MsgText(msg, "file")));
                    if (string.IsNullOrEmpty(file) || file == "." || file == "..")
                    {
                        ReplyHitSounds(ser, null, false, "默认打击音不能删除");
                        return;
                    }
                    string full = Path.Combine(HitsDir, file);
                    if (!File.Exists(full))
                    {
                        ReplyHitSounds(ser, null, false, "打击音不存在");
                        return;
                    }
                    File.Delete(full);
                    manifest.Remove(file);
                    WriteHitManifest(manifest);
                    ReplyHitSounds(ser, null, true, "已删除打击音");
                    return;
                }
            }
            catch (Exception ex)
            {
                try { ReplyHitSounds(ser, null, false, ex.Message); }
                catch { /* 页面可能已关闭 */ }
            }
        }

        private static readonly string[] ImportedExts =
        {
            ".mc", ".osu", ".ogg", ".mp3", ".wav", ".m4a", ".flac",
            ".jpg", ".jpeg", ".png", ".gif", ".bmp", ".webp"
        };

        // 从 .osu 的 [Metadata] 里取标题，优先 TitleUnicode
        private static string ReadOsuTitle(string text)
        {
            bool inMeta = false;
            string title = "";
            string titleUnicode = "";
            using (StringReader reader = new StringReader(text))
            {
                string line;
                while ((line = reader.ReadLine()) != null)
                {
                    string t = line.Trim().TrimStart('\uFEFF');
                    if (t == "[Metadata]") { inMeta = true; continue; }
                    if (t.StartsWith("[", StringComparison.Ordinal)) { inMeta = false; continue; }
                    if (!inMeta) continue;
                    if (t.StartsWith("TitleUnicode:", StringComparison.OrdinalIgnoreCase))
                        titleUnicode = t.Substring(13).Trim();
                    else if (t.StartsWith("Title:", StringComparison.OrdinalIgnoreCase))
                        title = t.Substring(6).Trim();
                }
            }
            return string.IsNullOrWhiteSpace(titleUnicode) ? title : titleUnicode;
        }

        private static string SanitizeFileName(string s)
        {
            if (s == null) return "";
            char[] bad = Path.GetInvalidFileNameChars();
            StringBuilder sb = new StringBuilder();
            foreach (char c in s) sb.Append(Array.IndexOf(bad, c) >= 0 ? '_' : c);
            return sb.ToString();
        }

        // 扫描 musics/ 生成文件清单 musics/_auto.json。
        // 网页据此发现曲目，所以以后往 musics/ 里丢一个新目录（或往旧目录里加一张谱面）
        // 重启就能用，不必手写 index.json。写不进去（只读目录等）就静默跳过，
        // 网页会自动退回手写的 musics/index.json。
        // ---------- 自动检测无用文件 / 文件夹 ----------
        // 白名单规则，只认这几类，绝不碰源码、曲库、waste 自身。
        // 每条候选返回相对 appDir 的路径（正斜杠），网页勾选后传回来移动。
        private static readonly string[] JunkExtensions = { ".tmp", ".bak", ".log", ".old", ".swp" };
        // desktop.ini / .DS_Store 是文件夹显示配置（图标、视图），保留不动
        private static readonly string[] JunkFileNames = { "thumbs.db" };

        private static bool IsJunkFile(string fullPath)
        {
            string name = Path.GetFileName(fullPath);
            if (string.IsNullOrEmpty(name)) return false;
            string lower = name.ToLowerInvariant();
            if (Array.IndexOf(JunkFileNames, lower) >= 0) return true;
            if (Array.IndexOf(JunkExtensions, Path.GetExtension(lower)) >= 0) return true;
            // Office 锁文件 ~$xxx.docx
            if (lower.StartsWith("~$")) return true;
            return false;
        }

        // 判断相对路径是否属于受保护区域（waste / musics / 隐藏目录）
        private static bool IsProtected(string rel)
        {
            string first = rel.Replace('\\', '/').Split('/')[0];
            return first == "waste" || first == "musics" || first.StartsWith(".");
        }

        private List<Dictionary<string, object>> ScanJunk()
        {
            List<Dictionary<string, object>> result = new List<Dictionary<string, object>>();
            if (string.IsNullOrEmpty(appDir) || !Directory.Exists(appDir)) return result;

            // 1) 打包中间产物目录：整个 installer/build（每次打包都会重建）
            string buildDir = Path.Combine(appDir, "installer", "build");
            if (Directory.Exists(buildDir))
            {
                long size = 0;
                int n = 0;
                foreach (string f in Directory.GetFiles(buildDir, "*", SearchOption.AllDirectories))
                {
                    size += new FileInfo(f).Length;
                    n++;
                }
                result.Add(new Dictionary<string, object>
                {
                    { "path", "installer/build" }, { "kind", "dir" },
                    { "reason", "打包中间产物（含卸载程序生成副本，下次打包自动重建）" }, { "count", n }, { "bytes", size }
                });
            }

            // 2) 临时/缓存文件：只在应用根目录与一层子目录里找，跳过受保护区域
            string[] topFiles = Directory.GetFiles(appDir, "*", SearchOption.TopDirectoryOnly);
            foreach (string f in topFiles)
            {
                if (!IsJunkFile(f)) continue;
                result.Add(new Dictionary<string, object>
                {
                    { "path", Path.GetFileName(f) }, { "kind", "file" },
                    { "reason", "临时文件" }, { "count", 1 }, { "bytes", new FileInfo(f).Length }
                });
            }

            foreach (string dir in Directory.GetDirectories(appDir, "*", SearchOption.TopDirectoryOnly))
            {
                string dirName = Path.GetFileName(dir);
                if (IsProtected(dirName)) continue;
                foreach (string f in Directory.GetFiles(dir, "*", SearchOption.TopDirectoryOnly))
                {
                    if (!IsJunkFile(f)) continue;
                    result.Add(new Dictionary<string, object>
                    {
                        { "path", dirName + "/" + Path.GetFileName(f) }, { "kind", "file" },
                        { "reason", "临时文件" }, { "count", 1 }, { "bytes", new FileInfo(f).Length }
                    });
                }
            }

            return result;
        }

        // 再次校验：网页传回来的路径必须仍然符合白名单，防止伪造路径移走任意文件
        private bool CanMoveToWaste(string rel, bool isDir)
        {
            if (string.IsNullOrWhiteSpace(rel)) return false;
            if (IsProtected(rel)) return false;
            // 不允许 .. 逃出 appDir
            if (rel.Contains("..")) return false;

            if (isDir)
            {
                // 目录只允许 installer/build
                return rel.Replace('\\', '/').TrimEnd('/') == "installer/build";
            }
            return IsJunkFile(Path.Combine(appDir, rel.Replace('/', Path.DirectorySeparatorChar)));
        }

        private void WriteAutoListing()
        {
            try
            {
                string musics = Path.Combine(appDir, "musics");
                if (!Directory.Exists(musics)) return;

            string[] exts = { ".mc", ".osu", ".ogg", ".mp3", ".wav", ".m4a", ".flac",
                              ".jpg", ".jpeg", ".png", ".gif", ".bmp", ".webp" };

                StringBuilder sb = new StringBuilder();
                sb.Append("{\"songs\":[");
                bool first = true;

                foreach (string dir in Directory.GetDirectories(musics))
                {
                    string name = Path.GetFileName(dir);
                    if (name.StartsWith("_") || name.StartsWith(".")) continue;

                    List<string> files = new List<string>();
                    foreach (string file in Directory.GetFiles(dir))
                    {
                        string ext = Path.GetExtension(file).ToLowerInvariant();
                        if (Array.IndexOf(exts, ext) >= 0) files.Add(Path.GetFileName(file));
                    }
                    if (files.Count == 0) continue;

                    // 目录创建时间（Unix 毫秒），网页据此按导入先后排序
                    long created = 0;
                    try
                    {
                        created = (long)(Directory.GetCreationTimeUtc(dir)
                            - new DateTime(1970, 1, 1, 0, 0, 0, DateTimeKind.Utc)).TotalMilliseconds;
                    }
                    catch { /* 取不到就按 0 处理 */ }

                    if (!first) sb.Append(',');
                    first = false;
                    sb.Append("{\"folder\":").Append(JsonStr(name)).Append(",\"created\":")
                      .Append(created.ToString()).Append(",\"files\":[");
                    for (int i = 0; i < files.Count; i++)
                    {
                        if (i > 0) sb.Append(',');
                        sb.Append(JsonStr(files[i]));
                    }
                    sb.Append("]}");
                }

                // 根目录下直接放的 .mcz 也一并列出
                foreach (string file in Directory.GetFiles(musics, "*.mcz"))
                {
                    if (!first) sb.Append(',');
                    first = false;
                    sb.Append("{\"mcz\":").Append(JsonStr(Path.GetFileName(file))).Append("}");
                }

                sb.Append("]}");
                File.WriteAllText(Path.Combine(musics, "_auto.json"), sb.ToString(), new UTF8Encoding(false));
            }
            catch
            {
                // 忽略：网页会用 musics/index.json 兜底
            }
        }

        private static string JsonStr(string s)
        {
            StringBuilder sb = new StringBuilder("\"");
            foreach (char c in s)
            {
                switch (c)
                {
                    case '"': sb.Append("\\\""); break;
                    case '\\': sb.Append("\\\\"); break;
                    case '\n': sb.Append("\\n"); break;
                    case '\r': sb.Append("\\r"); break;
                    case '\t': sb.Append("\\t"); break;
                    default:
                        if (c < 0x20) sb.Append("\\u").Append(((int)c).ToString("x4"));
                        else sb.Append(c);
                        break;
                }
            }
            return sb.Append("\"").ToString();
        }

        // 消息过滤器会在按键派发给 WebView2 之前先看到 F11，避免被浏览器控件吞掉
        public bool PreFilterMessage(ref Message m)
        {
            const int WM_KEYDOWN = 0x0100;
            if (m.Msg == WM_KEYDOWN && (Keys)(int)m.WParam == Keys.F11)
            {
                bool repeat = ((long)m.LParam & (1L << 30)) != 0;
                if (!repeat) ToggleFullscreen();
                return true;
            }
            return false;
        }

        protected override bool ProcessCmdKey(ref Message msg, Keys keyData)
        {
            if (keyData == Keys.F11)
            {
                ToggleFullscreen();
                return true;
            }
            return base.ProcessCmdKey(ref msg, keyData);
        }

        private void ToggleFullscreen()
        {
            // 消息过滤器和网页兜底可能同时触发，250ms 内只认一次
            if ((DateTime.Now - lastFullscreenToggle).TotalMilliseconds < 250) return;
            lastFullscreenToggle = DateTime.Now;

            if (!fullscreen)
            {
                FormBorderStyle = FormBorderStyle.None;
                WindowState = FormWindowState.Normal;
                WindowState = FormWindowState.Maximized;
                fullscreen = true;
            }
            else
            {
                FormBorderStyle = FormBorderStyle.Sizable;
                WindowState = FormWindowState.Normal;
                ClientSize = windowedSize;
                fullscreen = false;
            }
        }
    }

}
