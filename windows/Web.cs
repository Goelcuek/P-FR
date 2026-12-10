// The built-in window: the app page inside Microsoft Edge WebView2 (part of Windows 10/11).
// Only this file uses the WebView2 files in windows\lib. If they cannot be loaded,
// P-FR.exe still starts and shows the app in an Edge window instead (see App.cs).
using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.IO;
using System.Threading.Tasks;
using System.Web.Script.Serialization;
using System.Windows.Forms;
using Microsoft.Web.WebView2.Core;
using Microsoft.Web.WebView2.WinForms;

namespace PFR
{
    class WebPart
    {
        readonly MainForm form;
        readonly string url, appDir, dataDir;
        readonly JavaScriptSerializer json = new JavaScriptSerializer();
        WebView2 web;

        public WebPart(MainForm form, string url, string appDir, string dataDir)
        {
            this.form = form; this.url = url; this.appDir = appDir; this.dataDir = dataDir;
        }

        public bool Ready { get { return web != null && web.CoreWebView2 != null; } }

        public async void Start()
        {
            try
            {
                string arch = (Environment.GetEnvironmentVariable("PROCESSOR_ARCHITECTURE") ?? "AMD64").ToUpperInvariant();
                string folder = arch == "ARM64" ? "win-arm64" : arch == "X86" ? "win-x86" : "win-x64";
                string loader = Path.Combine(Path.Combine(Path.Combine(Path.Combine(Path.Combine(appDir, "windows"), "lib"), "runtimes"), folder), "native");
                if (Directory.Exists(loader)) CoreWebView2Environment.SetLoaderDllFolderPath(loader);
                Server.Note("Starting the window (WebView2 loader: " + loader + ")");
                CoreWebView2Environment env = await CoreWebView2Environment.CreateAsync(null, Path.Combine(dataDir, "WebView2"));
                web = new WebView2();
                web.Dock = DockStyle.Fill;
                web.DefaultBackgroundColor = form.BackColor;
                form.Controls.Add(web);
                await web.EnsureCoreWebView2Async(env);
                Setup(web.CoreWebView2);
            }
            catch (Exception ex)
            {
                web = null;
                form.WebFailed(ex);
            }
        }

        void Setup(CoreWebView2 cw)
        {
            cw.Settings.IsStatusBarEnabled = false;
            cw.Settings.IsZoomControlEnabled = false;      // Ctrl+wheel zooms the canvas, not the page
            cw.Settings.IsGeneralAutofillEnabled = false;
            cw.Settings.IsPasswordAutosaveEnabled = false;
            cw.DocumentTitleChanged += delegate { form.Text = string.IsNullOrEmpty(cw.DocumentTitle) ? "P-FR" : cw.DocumentTitle; };
            cw.WebMessageReceived += OnWebMessage;
            cw.NewWindowRequested += delegate (object s, CoreWebView2NewWindowRequestedEventArgs a)
            {
                // Web links open in the normal browser; the app's own windows (print, previews) stay here
                Uri u;
                if (Uri.TryCreate(a.Uri, UriKind.Absolute, out u) && (u.Scheme == "http" || u.Scheme == "https") && !a.Uri.StartsWith(url))
                {
                    a.Handled = true;
                    try { Process.Start(new ProcessStartInfo(a.Uri) { UseShellExecute = true }); } catch { }
                }
            };
            cw.NavigationStarting += delegate (object s, CoreWebView2NavigationStartingEventArgs a)
            {
                // The window only ever shows the app
                if (!a.Uri.StartsWith(url) && !a.Uri.StartsWith("about:") && !a.Uri.StartsWith("blob:") && !a.Uri.StartsWith("data:"))
                {
                    a.Cancel = true;
                    Uri u;
                    if (Uri.TryCreate(a.Uri, UriKind.Absolute, out u) && (u.Scheme == "http" || u.Scheme == "https" || u.Scheme == "mailto"))
                        try { Process.Start(new ProcessStartInfo(a.Uri) { UseShellExecute = true }); } catch { }
                }
            };
            cw.PermissionRequested += delegate (object s, CoreWebView2PermissionRequestedEventArgs a)
            {
                if (a.PermissionKind == CoreWebView2PermissionKind.Notifications || a.PermissionKind == CoreWebView2PermissionKind.ClipboardRead)
                    a.State = CoreWebView2PermissionState.Allow;
            };
            Server.Note("Window ready, WebView2 " + cw.Environment.BrowserVersionString + ", " + url);
            cw.Navigate(url);
        }

        // Closing: the page saves first and warns about copies still running ("ok"), then asks to quit
        public Task<string> AskClose()
        {
            return web.CoreWebView2.ExecuteScriptAsync("window.PFR_closing ? (window.PFR_closing(), 'ok') : 'none'");
        }

        // The page asks for the real paths of dropped files and folders
        void OnWebMessage(object sender, CoreWebView2WebMessageReceivedEventArgs e)
        {
            try
            {
                Dictionary<string, object> m = json.Deserialize<Dictionary<string, object>>(e.WebMessageAsJson);
                object op, id;
                if (m == null || !m.TryGetValue("op", out op) || (string)op != "paths" || !m.TryGetValue("id", out id)) return;
                List<string> paths = new List<string>();
                IReadOnlyList<object> objs = e.AdditionalObjects;
                if (objs != null)
                    foreach (object o in objs)
                    {
                        CoreWebView2File f = o as CoreWebView2File;
                        paths.Add(f != null ? f.Path : null);
                    }
                Dictionary<string, object> reply = new Dictionary<string, object>();
                reply["id"] = id; reply["paths"] = paths;
                web.CoreWebView2.PostWebMessageAsJson(json.Serialize(reply));
            }
            catch (Exception ex) { Server.Log(ex); }
        }
    }
}
