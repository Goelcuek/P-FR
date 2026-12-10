// P-FR for Windows: the program you double-click (P-FR.exe).
// Shows the app in its own window (Microsoft Edge WebView2, which is part of Windows 10/11).
// If WebView2 is missing, the app opens in an Edge or Chrome app window instead.
// Build it with "Build P-FR.cmd" (uses the C# compiler that comes with Windows).
using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Drawing;
using System.IO;
using System.Runtime.InteropServices;
using System.Threading;
using System.Web.Script.Serialization;
using System.Windows.Forms;
using System.Reflection;
using System.Runtime.CompilerServices;

namespace PFR
{
    static class Program
    {
        [DllImport("user32.dll")] static extern bool SetProcessDPIAware();
        [DllImport("user32.dll")] static extern bool SetProcessDpiAwarenessContext(IntPtr value);

        [STAThread]
        static void Main()
        {
            Server.Note("P-FR.exe started (" + (Environment.Is64BitProcess ? "64" : "32") + "-bit, .NET " + Environment.Version + ", Windows " + Environment.OSVersion.Version + ")");
            AppDomain.CurrentDomain.UnhandledException += delegate (object s, UnhandledExceptionEventArgs e)
            {
                Exception ex = e.ExceptionObject as Exception;
                if (ex != null) Server.Log(ex);
                MessageBox.Show("P-FR stopped because of an error:\n\n" + (ex != null ? ex.Message : "") + "\n\nDetails are in %APPDATA%\\P-FR\\companion.log", "P-FR", MessageBoxButtons.OK, MessageBoxIcon.Error);
            };
            // The WebView2 parts are in windows\lib next to P-FR.exe
            AppDomain.CurrentDomain.AssemblyResolve += delegate (object s, ResolveEventArgs a)
            {
                string file = Path.Combine(Path.Combine(Path.Combine(AppDomain.CurrentDomain.BaseDirectory, "windows"), "lib"), new AssemblyName(a.Name).Name + ".dll");
                return File.Exists(file) ? Assembly.LoadFrom(file) : null;
            };
            try { Run(); }
            catch (Exception e)
            {
                Server.Log(e);
                MessageBox.Show("P-FR could not start:\n\n" + e.Message + "\n\nDetails are in %APPDATA%\\P-FR\\companion.log", "P-FR", MessageBoxButtons.OK, MessageBoxIcon.Error);
            }
        }

        static void Run()
        {
            bool created;
            using (Mutex m = new Mutex(true, "Local\\P-FR-app", out created))
            {
                if (!created)
                {
                    // Already running: bring its window to the front
                    Server.Note("Already running: asking the other P-FR.exe to show its window");
                    if (Server.ActivateRunning()) return;
                    if (!m.WaitOne(5000)) { MessageBox.Show("P-FR is already running, but its window does not respond.\n\nEnd P-FR.exe in Task Manager and start it again.", "P-FR"); return; }
                }
                try
                {
                    try { SetProcessDpiAwarenessContext(new IntPtr(-4)); } catch { try { SetProcessDPIAware(); } catch { } }
                    Application.EnableVisualStyles();
                    Application.SetCompatibleTextRenderingDefault(false);
                    Application.ThreadException += delegate (object s, ThreadExceptionEventArgs e) { Server.Log(e.Exception); };
                    Application.Run(new MainForm());
                }
                catch (Exception e)
                {
                    Server.Log(e);
                    MessageBox.Show("P-FR could not start:\n\n" + e.Message + "\n\nDetails are in %APPDATA%\\P-FR\\companion.log", "P-FR", MessageBoxButtons.OK, MessageBoxIcon.Error);
                }
            }
        }
    }

    class MainForm : Form, IHost, INativeHost
    {
        readonly Server server;
        readonly string appDir = AppDomain.CurrentDomain.BaseDirectory.TrimEnd('\\');
        readonly string dataDir = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "P-FR");
        readonly JavaScriptSerializer json = new JavaScriptSerializer();
        bool closeOk, browserMode;
        DateTime closeAsked = DateTime.MinValue;
        Process browser;
        System.Windows.Forms.Timer watch;
        object web;      // WebPart (Web.cs) when the built-in window runs

        public MainForm()
        {
            Text = "P-FR";
            try { Icon = Icon.ExtractAssociatedIcon(Application.ExecutablePath); } catch { }
            BackColor = Color.FromArgb(243, 244, 246);
            StartPosition = FormStartPosition.Manual;
            server = new Server(appDir, Server.DefaultConfigPath(), this);
            RestoreBounds_();
            if (!File.Exists(Path.Combine(appDir, "index.html")))
                throw new Exception("index.html was not found next to P-FR.exe. Keep P-FR.exe in the P-FR folder.");
            if (!server.Start()) throw new Exception("No free local port for P-FR (47815-47820).");
        }

        protected override void OnLoad(EventArgs e)
        {
            base.OnLoad(e);
            Server.Note("Window shown, server at " + server.Url);
#if NOWEBVIEW
            StartBrowserMode();
#else
            StartWebView();
#endif
        }

        // ------------------------------------------------------------ window
        void RestoreBounds_()
        {
            Rectangle wa = Screen.PrimaryScreen.WorkingArea;
            Rectangle r = new Rectangle(wa.X + wa.Width / 20, wa.Y + wa.Height / 20, wa.Width * 9 / 10, wa.Height * 9 / 10);
            bool max = false;
            string saved = server.Cfg("window");
            if (!string.IsNullOrEmpty(saved))
            {
                string[] p = saved.Split(',');
                int x, y, w, h;
                if (p.Length >= 5 && int.TryParse(p[0], out x) && int.TryParse(p[1], out y) && int.TryParse(p[2], out w) && int.TryParse(p[3], out h))
                {
                    Rectangle s = new Rectangle(x, y, Math.Max(w, 600), Math.Max(h, 400));
                    foreach (Screen sc in Screen.AllScreens) if (sc.WorkingArea.IntersectsWith(s)) { r = s; break; }
                    max = p[4] == "1";
                }
            }
            Bounds = r;
            if (max) WindowState = FormWindowState.Maximized;
        }

        void SaveBounds()
        {
            try
            {
                Rectangle r = WindowState == FormWindowState.Normal ? Bounds : RestoreBounds;
                server.SetCfg("window", r.X + "," + r.Y + "," + r.Width + "," + r.Height + "," + (WindowState == FormWindowState.Maximized ? "1" : "0"));
            }
            catch { }
        }

        protected override void OnFormClosing(FormClosingEventArgs e)
        {
#if !NOWEBVIEW
            if (!closeOk && !browserMode && web != null && WebReady() && e.CloseReason == CloseReason.UserClosing)
            {
                // Let the page save first and warn about copies still running; it answers with "quit".
                // A second click after a few seconds closes in any case.
                if ((DateTime.UtcNow - closeAsked).TotalSeconds < 6 || closeAsked == DateTime.MinValue)
                {
                    e.Cancel = true;
                    if (closeAsked == DateTime.MinValue) closeAsked = DateTime.UtcNow;
                    AskPageToClose();
                    return;
                }
            }
#endif
            if (!browserMode) SaveBounds();
            base.OnFormClosing(e);
        }

#if !NOWEBVIEW
        async void AskPageToClose()
        {
            try
            {
                string r = await WebAskClose();
                if (r != "\"ok\"") { closeOk = true; Close(); return; }
                // The page shows a question if needed; asking again later starts over
                System.Windows.Forms.Timer t = new System.Windows.Forms.Timer();
                t.Interval = 6000;
                t.Tick += delegate { t.Stop(); t.Dispose(); closeAsked = DateTime.MinValue; };
                t.Start();
            }
            catch { closeOk = true; Close(); }
        }
#endif

        protected override void OnFormClosed(FormClosedEventArgs e)
        {
            base.OnFormClosed(e);
            Application.Exit();
        }

        // ------------------------------------------------------------ WebView2 (in Web.cs)
#if !NOWEBVIEW
        // Kept in its own class and only touched inside try: if the WebView2 files cannot be loaded,
        // P-FR still starts and uses an Edge window instead.
        void StartWebView()
        {
            try { StartWebViewCore(); }
            catch (Exception ex) { WebFailed(ex); }
        }
        [MethodImpl(MethodImplOptions.NoInlining)]
        void StartWebViewCore()
        {
            WebPart w = new WebPart(this, server.Url, appDir, dataDir);
            web = w;
            w.Start();
        }
        [MethodImpl(MethodImplOptions.NoInlining)]
        bool WebReady() { return ((WebPart)web).Ready; }
        [MethodImpl(MethodImplOptions.NoInlining)]
        System.Threading.Tasks.Task<string> WebAskClose() { return ((WebPart)web).AskClose(); }
#endif

        public void WebFailed(Exception ex)
        {
            // WebView2 missing or blocked: use an Edge/Chrome app window instead
            Server.Log(ex);
            web = null;
            foreach (Control c in Controls) c.Dispose();
            Controls.Clear();
            MessageBox.Show(this, "The built-in window (Microsoft Edge WebView2) could not start:\n\n" + ex.Message + "\n\nP-FR opens in an Edge window instead.", "P-FR", MessageBoxButtons.OK, MessageBoxIcon.Information);
            StartBrowserMode();
        }

        // ------------------------------------------------------------ fallback: Edge / Chrome app window
        static string FindBrowser()
        {
            List<string> c = new List<string>();
            foreach (string env in new string[] { "ProgramFiles(x86)", "ProgramFiles", "LOCALAPPDATA" })
            {
                string b = Environment.GetEnvironmentVariable(env);
                if (string.IsNullOrEmpty(b)) continue;
                c.Add(Path.Combine(b, @"Microsoft\Edge\Application\msedge.exe"));
                c.Add(Path.Combine(b, @"Google\Chrome\Application\chrome.exe"));
            }
            foreach (string p in c) if (File.Exists(p)) return p;
            return null;
        }

        void StartBrowserMode()
        {
            browserMode = true;
            // This window stays hidden; it is only there for the Windows dialogs
            ShowInTaskbar = false;
            Opacity = 0;
            WindowState = FormWindowState.Minimized;
            OpenBrowserWindow();
            watch = new System.Windows.Forms.Timer();
            watch.Interval = 5000;
            watch.Tick += delegate
            {
                // Stops when the app window is closed (and nothing is still being copied)
                bool gone = browser == null || browser.HasExited;
                if (gone && (DateTime.UtcNow - server.LastSeen).TotalSeconds > 75 && server.RunningJobs() == 0) { closeOk = true; Close(); }
            };
            watch.Start();
        }

        void OpenBrowserWindow()
        {
            string exe = FindBrowser();
            try
            {
                Server.Note("Opening the app in " + (exe ?? "the default browser"));
                if (exe == null) { Process.Start(new ProcessStartInfo(server.Url) { UseShellExecute = true }); return; }
                // Its own browser profile: the window is a separate process P-FR can follow
                string args = "--app=" + server.Url + " --user-data-dir=\"" + Path.Combine(dataDir, "Browser") + "\" --no-first-run --no-default-browser-check";
                browser = Process.Start(new ProcessStartInfo(exe, args) { UseShellExecute = false });
            }
            catch (Exception e)
            {
                Server.Log(e);
                MessageBox.Show("P-FR could not open its window: " + e.Message + "\n\nYou can open it yourself in Edge or Chrome:\n" + server.Url, "P-FR");
            }
        }

        // ------------------------------------------------------------ IHost (called from the server's threads)
        T OnUi<T>(Func<T> f)
        {
            if (!InvokeRequired) return f();
            return (T)Invoke(f);
        }

        // Dialogs need a window to sit on. With the browser window there is none of ours on screen,
        // so a small invisible one keeps the dialog in front.
        Form DialogOwner()
        {
            if (!browserMode) return this;
            Form f = new Form();
            f.TopMost = true; f.ShowInTaskbar = false; f.Opacity = 0; f.FormBorderStyle = FormBorderStyle.None;
            f.StartPosition = FormStartPosition.CenterScreen; f.Size = new Size(1, 1);
            f.Show(); f.Activate();
            return f;
        }
        void DoneWith(Form owner) { if (owner != this) owner.Dispose(); }

        public string PickFolder(string title, string initial)
        {
            return OnUi<string>(delegate
            {
                Form owner = DialogOwner();
                try { return FolderDialog.Show(owner.Handle, title, initial) ?? ""; }
                catch (Exception e)
                {
                    Server.Log(e);
                    using (FolderBrowserDialog d = new FolderBrowserDialog())
                    {
                        d.Description = title; d.ShowNewFolderButton = true;
                        if (Directory.Exists(initial)) d.SelectedPath = initial;
                        return d.ShowDialog(owner) == DialogResult.OK ? d.SelectedPath : "";
                    }
                }
                finally { DoneWith(owner); }
            });
        }

        public string SaveFile(string title, string name, string initialDir)
        {
            return OnUi<string>(delegate
            {
                Form owner = DialogOwner();
                try
                {
                    using (SaveFileDialog d = new SaveFileDialog())
                    {
                        d.Title = title; d.FileName = name; d.DefaultExt = "zip"; d.AddExtension = true;
                        d.Filter = "ZIP archive (*.zip)|*.zip"; d.OverwritePrompt = true;
                        if (Directory.Exists(initialDir)) d.InitialDirectory = initialDir;
                        return d.ShowDialog(owner) == DialogResult.OK ? d.FileName : "";
                    }
                }
                finally { DoneWith(owner); }
            });
        }

        public void Open(string full, string action)
        {
            // Word for .docx, Excel for .xlsx ...: whatever Windows uses when you double-click the file
            if (action == "show") Process.Start("explorer.exe", "/select,\"" + full + "\"");
            else Process.Start(new ProcessStartInfo(full) { UseShellExecute = true, WorkingDirectory = Path.GetDirectoryName(full) });
        }

        public void Quit()
        {
            BeginInvoke((MethodInvoker)delegate { closeOk = true; Close(); });
        }

        public void Activate_()
        {
            if (browserMode) { OpenBrowserWindow(); return; }
            if (WindowState == FormWindowState.Minimized) WindowState = FormWindowState.Normal;
            Activate();
        }

        void IHost.Activate()
        {
            BeginInvoke((MethodInvoker)Activate_);
        }
    }

    // The modern Windows folder dialog (the one with the address bar and Quick access)
    static class FolderDialog
    {
        [ComImport, Guid("DC1C5A9C-E88A-4dde-A5A1-60F82A20AEF7")] class FileOpenDialogCo { }

        [ComImport, Guid("42f85136-db7e-439c-85f1-e4075d135fc8"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
        interface IFileDialog
        {
            [PreserveSig] int Show(IntPtr parent);
            void SetFileTypes(uint c, IntPtr specs);
            void SetFileTypeIndex(uint i);
            void GetFileTypeIndex(out uint i);
            void Advise(IntPtr sink, out uint cookie);
            void Unadvise(uint cookie);
            void SetOptions(uint fos);
            void GetOptions(out uint fos);
            void SetDefaultFolder(IShellItem item);
            void SetFolder(IShellItem item);
            void GetFolder(out IShellItem item);
            void GetCurrentSelection(out IShellItem item);
            void SetFileName([MarshalAs(UnmanagedType.LPWStr)] string name);
            void GetFileName([MarshalAs(UnmanagedType.LPWStr)] out string name);
            void SetTitle([MarshalAs(UnmanagedType.LPWStr)] string title);
            void SetOkButtonLabel([MarshalAs(UnmanagedType.LPWStr)] string text);
            void SetFileNameLabel([MarshalAs(UnmanagedType.LPWStr)] string text);
            void GetResult(out IShellItem item);
        }

        [ComImport, Guid("43826d1e-e718-42ee-bc55-a1e261c37bfe"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
        interface IShellItem
        {
            void BindToHandler(IntPtr pbc, ref Guid bhid, ref Guid riid, out IntPtr ppv);
            void GetParent(out IShellItem item);
            void GetDisplayName(uint sigdn, out IntPtr name);
            void GetAttributes(uint mask, out uint attribs);
            void Compare(IShellItem other, uint hint, out int order);
        }

        [DllImport("shell32.dll", CharSet = CharSet.Unicode, PreserveSig = false)]
        static extern void SHCreateItemFromParsingName(string path, IntPtr pbc, ref Guid riid, out IShellItem item);

        const uint FOS_PICKFOLDERS = 0x20, FOS_FORCEFILESYSTEM = 0x40, FOS_PATHMUSTEXIST = 0x800;
        const uint SIGDN_FILESYSPATH = 0x80058000;
        const int ERROR_CANCELLED = unchecked((int)0x800704C7);

        // Returns the chosen folder, or null when cancelled
        public static string Show(IntPtr owner, string title, string initial)
        {
            IFileDialog d = (IFileDialog)new FileOpenDialogCo();
            try
            {
                uint o; d.GetOptions(out o);
                d.SetOptions(o | FOS_PICKFOLDERS | FOS_FORCEFILESYSTEM | FOS_PATHMUSTEXIST);
                d.SetTitle(title);
                if (!string.IsNullOrEmpty(initial) && Directory.Exists(initial))
                {
                    try
                    {
                        Guid iid = typeof(IShellItem).GUID; IShellItem it;
                        SHCreateItemFromParsingName(initial, IntPtr.Zero, ref iid, out it);
                        d.SetFolder(it);
                    }
                    catch { }
                }
                int hr = d.Show(owner);
                if (hr == ERROR_CANCELLED) return null;
                if (hr != 0) Marshal.ThrowExceptionForHR(hr);
                IShellItem res; d.GetResult(out res);
                IntPtr p; res.GetDisplayName(SIGDN_FILESYSPATH, out p);
                try { return Marshal.PtrToStringUni(p); } finally { Marshal.FreeCoTaskMem(p); }
            }
            finally { Marshal.ReleaseComObject(d); }
        }
    }
}
