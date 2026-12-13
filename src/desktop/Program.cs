using System;
using System.IO;
using System.Linq;
using System.Reflection;
using System.Windows.Forms;

[assembly: AssemblyTitle("ReadCraft")]
[assembly: System.Runtime.Versioning.TargetFramework(".NETFramework,Version=v4.8")]
[assembly: AssemblyProduct("ReadCraft")]
[assembly: AssemblyDescription("ReadCraft 英文精读与 PDF 排版")]
[assembly: AssemblyVersion("1.0.0.0")]
[assembly: AssemblyFileVersion("1.0.0")]
[assembly: AssemblyInformationalVersion("1.0.0")]

namespace ReadCraft {
    internal static class Program {
#if TEST
        internal static readonly string Root = Path.GetFullPath(Path.Combine(AppDomain.CurrentDomain.BaseDirectory, @"..\tmp"));
        internal static readonly string Data = Path.Combine(Root, "test-" + Guid.NewGuid().ToString("N"));
#else
        internal static readonly string Data = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "ReadCraft");
#endif
        internal static string Profile { get; private set; }

        // Keep the pointer and native loader per Windows user. No path is read
        // from the shared EXE folder or the process working directory.
        internal static string ResolveProfile(string root) {
            string config = Path.Combine(root, "profile-path.txt");
            string path;
            try { path = File.ReadAllText(config).Trim(); }
            catch (FileNotFoundException) { return Path.Combine(root, "Profile"); }
            // A missing drive must not silently open an empty second library.
            if (path.Length < 3 || !char.IsLetter(path[0]) || path[1] != ':' ||
                (path[2] != '\\' && path[2] != '/') || path.IndexOfAny(new[] {'\r','\n'}) >= 0 ||
                !Directory.Exists(path))
                throw new IOException("找不到配置的文章库目录。请检查目录是否可用，或修正 " + config);
            return Path.GetFullPath(path);
        }

        internal static Stream Resource(string name) {
            return Assembly.GetExecutingAssembly().GetManifestResourceStream(name);
        }

        static byte[] Bytes(string name) {
            using (var stream = Resource(name))
            using (var buffer = new MemoryStream()) { stream.CopyTo(buffer); return buffer.ToArray(); }
        }

        [STAThread]
        static void Main() {
            Application.EnableVisualStyles();
            Application.SetCompatibleTextRenderingDefault(false);
            AppDomain.CurrentDomain.AssemblyResolve += (s, args) => {
                var name = new AssemblyName(args.Name).Name;
                if (name != "Microsoft.Web.WebView2.WinForms" && name != "Microsoft.Web.WebView2.Core") return null;
                return Assembly.Load(Bytes(name + ".dll"));
            };
            try {
#if TEST
                string name = InstanceTests.Name;
#else
                const string name = "ReadCraft";
#endif
                using (var instance = new SingleInstance(name)) {
                    bool first = instance.TryStart();
#if TEST
                    if (InstanceTests.IsProbe) {
                        Environment.ExitCode = first ? 2 : 0;
                        return;
                    }
                    InstanceTests.StartBurst();
#endif
                    if (first) Run(instance);
                }
#if TEST
                InstanceTests.CheckRestart();
#endif
            } catch (Exception ex) { Failure(ex); }
        }

        [System.Runtime.CompilerServices.MethodImpl(System.Runtime.CompilerServices.MethodImplOptions.NoInlining)]
        static void Run(SingleInstance instance) {
            string runtime = Path.Combine(Data, "Runtime", "1.0.3537.50");
            Directory.CreateDirectory(runtime);
            Profile = ResolveProfile(Data);
            var loader = Path.Combine(runtime, "WebView2Loader.dll");
            var binary = Bytes("WebView2Loader.dll");
            if (!File.Exists(loader) || !File.ReadAllBytes(loader).SequenceEqual(binary))
                File.WriteAllBytes(loader, binary);
            using (var window = new ReaderWindow(runtime)) {
                instance.Publish(window);
                Application.Run(window);
            }
        }

        internal static void Failure(Exception ex) {
            Environment.ExitCode = 1;
#if TEST
            File.WriteAllText(Path.Combine(Root, "results.json"), ex.ToString());
#else
            MessageBox.Show("ReadCraft 启动失败。请检查本地数据目录是否可写，以及是否已安装 Microsoft Edge WebView2 运行时。\n\n" +
                ex.GetBaseException().Message, "ReadCraft", MessageBoxButtons.OK, MessageBoxIcon.Error);
#endif
        }
    }
}
