using System;
using System.Drawing;
using System.IO;
using System.Net;
using System.Runtime.InteropServices;
using System.Threading;
using System.Threading.Tasks;
using System.Web.Script.Serialization;
using System.Windows.Forms;
using Microsoft.Web.WebView2.Core;
using Microsoft.Web.WebView2.WinForms;

namespace ReadCraft {
    internal sealed class ReaderWindow : Form {
        const string Origin = "https://readcraft.invalid/";
        const string StartUrl = Origin + "index.html";
        readonly WebView2 view = new WebView2();
        readonly JavaScriptSerializer json = new JavaScriptSerializer { MaxJsonLength = 48 * 1024 * 1024 };
        CancellationTokenSource network = new CancellationTokenSource();
        bool printing;
#if PHOTO_TEST
        bool cacheOnly;
        int networkAttempts;
#endif

        [DllImport("dwmapi.dll")]
        static extern int DwmSetWindowAttribute(IntPtr hwnd, int attr, ref int value, int size);

        internal ReaderWindow(string runtime) {
            Text = "ReadCraft";
            Icon = Icon.ExtractAssociatedIcon(Application.ExecutablePath);
            BackColor = Color.White;
            StartPosition = FormStartPosition.CenterScreen;
            Size = new Size(1350, 860);
            MinimumSize = new Size(850, 570);
            WindowState = FormWindowState.Maximized;
#if TEST
            ShowInTaskbar = false;
            Opacity = 0;
#endif
            view.Dock = DockStyle.Fill;
            view.AllowExternalDrop = false;
            Controls.Add(view);
            CoreWebView2Environment.SetLoaderDllFolderPath(runtime);
            ServicePointManager.SecurityProtocol = SecurityProtocolType.SystemDefault;
            ServicePointManager.DefaultConnectionLimit = 6;
            Shown += Initialize;
            FormClosed += (s, e) => { network.Cancel(); network.Dispose(); };
            FormClosing += (s, e) => { if (printing && e.CloseReason == CloseReason.UserClosing) e.Cancel = true; };
        }

        protected override void WndProc(ref Message message) {
            if (message.Msg == SingleInstance.ActivateMessage) {
                SingleInstance.Activate(Handle);
#if TEST
                InstanceTests.Activations++;
#endif
                return;
            }
            base.WndProc(ref message);
        }

        async void Initialize(object sender, EventArgs args) {
            try {
                var environment = await CoreWebView2Environment.CreateAsync(null, Program.Profile);
                await view.EnsureCoreWebView2Async(environment);
                var core = view.CoreWebView2;
                core.Settings.AreDevToolsEnabled = false;
                core.Settings.AreDefaultContextMenusEnabled = true;
                core.ContextMenuRequested += (s,e) => {
                    // Keep the native clipboard gestures, without exposing the browser UI.
                    for (int i = e.MenuItems.Count-1; i >= 0; i--) {
                        switch (e.MenuItems[i].Name) {
                            case "copy": case "cut": case "paste": case "pasteAndMatchStyle":
                            case "selectAll": case "undo": case "redo": break;
                            default: e.MenuItems.RemoveAt(i); break;
                        }
                    }
                    if (e.MenuItems.Count == 0) e.Handled = true;
                };
                core.Settings.AreBrowserAcceleratorKeysEnabled = false;
                core.Settings.AreHostObjectsAllowed = false;
                core.Settings.IsPasswordAutosaveEnabled = false;
                core.Settings.IsGeneralAutofillEnabled = false;
                core.Settings.IsStatusBarEnabled = false;
                core.Settings.IsZoomControlEnabled = false;
                core.Settings.IsPinchZoomEnabled = false;
                core.Settings.IsSwipeNavigationEnabled = false;
                core.NavigationStarting += (s, e) => e.Cancel = e.Uri != StartUrl;
                core.NewWindowRequested += (s, e) => e.Handled = true;
                core.PermissionRequested += (s, e) => e.State = CoreWebView2PermissionState.Deny;
                core.DownloadStarting += (s, e) => e.Cancel = true;
                core.AddWebResourceRequestedFilter("*", CoreWebView2WebResourceContext.All);
                core.WebResourceRequested += ServeLocal;
                core.WebMessageReceived += Receive;
                core.Navigate(StartUrl);
            } catch (Exception ex) { Program.Failure(ex); Close(); }
        }

        static void ServeLocal(object sender, CoreWebView2WebResourceRequestedEventArgs e) {
            var env = ((CoreWebView2)sender).Environment;
            string url = e.Request.Uri;
            string name = url.StartsWith(Origin, StringComparison.Ordinal) ? url.Substring(Origin.Length) : "";
            Stream stream = Program.Resource("web." + name);
            if (stream == null) {
                e.Response = env.CreateWebResourceResponse(null, 403, "Blocked", "Cache-Control: no-store");
                return;
            }
            string mime;
            switch (Path.GetExtension(name)) {
                case ".html": mime = "text/html; charset=utf-8"; break;
                case ".css": mime = "text/css; charset=utf-8"; break;
                case ".jpg": mime = "image/jpeg"; break;
                case ".svg": mime = "image/svg+xml"; break;
                default: mime = "text/javascript; charset=utf-8"; break;
            }
#if TEST
            if (name == "index.html") {
                using (var reader = new StreamReader(stream)) {
                    var html = reader.ReadToEnd().Replace("</body>",
#if PHOTO_TEST
                        "<script type='module' src='integration.js' data-photo='yes'></script></body>"
#elif LIVE
                        "<script type='module' src='integration.js' data-live='yes'></script></body>"
#else
                        "<script type='module' src='integration.js'></script></body>"
#endif
                    );
                    stream = new MemoryStream(System.Text.Encoding.UTF8.GetBytes(html));
                }
            }
#endif
            e.Response = env.CreateWebResourceResponse(stream, 200, "OK",
                "Content-Type: " + mime + "\r\nCache-Control: no-store\r\nX-Content-Type-Options: nosniff\r\n" +
                "Content-Security-Policy: default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; " +
                "img-src 'self' data:; base-uri 'none'; form-action 'none'; frame-ancestors 'none'; object-src 'none'");
        }

        public sealed class Request {
            public int id { get; set; }
            public string action { get; set; }
            public string value { get; set; }
        }

        void Reply(int id, object result, string error) {
            if (IsDisposed || view.IsDisposed || view.CoreWebView2 == null) return;
            view.CoreWebView2.PostWebMessageAsJson(json.Serialize(new { id, result, error }));
        }

        async void Receive(object sender, CoreWebView2WebMessageReceivedEventArgs e) {
            if (e.Source != StartUrl) return;
            Request req = null;
            try {
                req = json.Deserialize<Request>(e.WebMessageAsJson);
                if (req == null) return;
                object result = null;
                switch (req.action) {
                    case "fetch":
                    case "image":
#if PHOTO_TEST
                        if (cacheOnly) {
                            networkAttempts++;
                            throw new InvalidOperationException("Offline test: network disabled.");
                        }
#endif
                        var token = network.Token;
                        result = await Task.Run(() => WebFetch.Get(req.value, req.action == "image", token));
                        break;
                    case "cancel":
                        network.Cancel();
                        network.Dispose();
                        network = new CancellationTokenSource();
                        break;
                    case "theme":
                        int dark = req.value == "dark" ? 1 : 0;
                        DwmSetWindowAttribute(Handle, 20, ref dark, 4);
                        break;
                    case "export":
                        if (printing) throw new InvalidOperationException("正在导出，请稍候。");
                        printing = true;
                        try {
                            // Leave the WebView2 notification before displaying a modal Win32 dialog.
                            await Task.Yield();
                            result = await PdfWriter.Export(this, view.CoreWebView2, req.value);
                        } finally { printing = false; }
                        break;
                    case "profilePath":
                        result = Program.Profile;
                        break;
                    case "licenses":
                        using (var a = new StreamReader(Program.Resource("Readability-LICENSE.md")))
                        using (var b = new StreamReader(Program.Resource("Apache-2.0.txt")))
                        using (var c = new StreamReader(Program.Resource("WebView2-LICENSE.txt")))
                        using (var d = new StreamReader(Program.Resource("WebView2-NOTICE.txt")))
                            result = a.ReadToEnd() + "\n" + b.ReadToEnd() + "\nMicrosoft WebView2\n" + c.ReadToEnd() + "\n" + d.ReadToEnd();
                        break;
#if PHOTO_TEST
                    case "cacheOnly":
                        cacheOnly = true;
                        break;
                    case "offlineAttempts":
                        result = networkAttempts;
                        break;
                    case "capturePreview":
                        using (var image = File.Create(Path.Combine(Program.Root, req.value == "editor" ? "photo-editor.png" : "photo-preview.png")))
                            await view.CoreWebView2.CapturePreviewAsync(CoreWebView2CapturePreviewImageFormat.Png, image);
                        break;
#endif
#if TEST
                    case "instanceTest":
                        await InstanceTests.CheckWindow(this);
                        break;
                    case "pass": case "fail":
                        File.WriteAllText(Path.Combine(Program.Root, "results.json"), req.value);
                        Environment.ExitCode = req.action == "pass" ? 0 : 1;
                        BeginInvoke(new Action(Close));
                        return;
#endif
                    default: throw new InvalidOperationException("无法识别操作。");
                }
                Reply(req.id, result, null);
            } catch (OperationCanceledException) {
                if (req != null) Reply(req.id, null, "请求已取消或超时，请稍后重试。");
            } catch (Exception ex) {
                if (req != null) Reply(req.id, null, ex.Message);
            }
        }
    }
}
