using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.IO;
using System.Threading.Tasks;
using System.Windows.Forms;

namespace ReadCraft {
    // Test launches share a private instance ID, never the user's real one.
    internal static class InstanceTests {
        const string ProbeKey = "READCRAFT_TEST_GROUP";
        static readonly string Group = Environment.GetEnvironmentVariable(ProbeKey);
        internal static readonly bool IsProbe = Group != null;
        internal static readonly string Name = "ReadCraft.Tests." + (Group ?? Guid.NewGuid().ToString("N"));
        internal static int Activations;
        static readonly List<Process> Burst = new List<Process>();

        static Process Launch() {
            var start = new ProcessStartInfo(Application.ExecutablePath) {
                UseShellExecute = false, WindowStyle = ProcessWindowStyle.Hidden
            };
            start.EnvironmentVariables[ProbeKey] = Name.Substring("ReadCraft.Tests.".Length);
            return Process.Start(start);
        }

        internal static void StartBurst() {
            for (int i = 0; i < 5; i++) Burst.Add(Launch());
        }

        static async Task WaitForProbe(Process child) {
            using (child) {
                if (!await Task.Run(() => child.WaitForExit(8000)) || child.ExitCode != 0)
                    throw new Exception("Duplicate process acquired the window lock or did not exit.");
            }
        }

        static async Task CheckMessages(int expected) {
            for (int i = 0; i < 80 && Activations < expected; i++) await Task.Delay(25);
            if (Activations != expected) throw new Exception("Expected " + expected + " activations, got " + Activations);
        }

        internal static async Task CheckWindow(Form window) {
            string testRoot = Directory.CreateDirectory(Path.Combine(Program.Data, "profile-test")).FullName;
            if (Program.ResolveProfile(testRoot) != Path.Combine(testRoot, "Profile"))
                throw new Exception("Default profile path changed.");
            string config = Path.Combine(testRoot, "profile-path.txt");
            string custom = Directory.CreateDirectory(Path.Combine(testRoot, "阅读资料")).FullName;
            File.WriteAllText(config, custom + Environment.NewLine);
            if (Program.ResolveProfile(testRoot) != custom) throw new Exception("Wrong custom profile path.");
            foreach (string invalid in new[] { "", @".\Profile", Path.Combine(testRoot, "missing") }) {
                File.WriteAllText(config, invalid);
                try {
                    Program.ResolveProfile(testRoot);
                    throw new Exception("Silently switched libraries after an invalid path.");
                } catch (IOException) {}
            }
            foreach (var child in Burst) await WaitForProbe(child);
            await CheckMessages(Burst.Count);
            var original = window.Handle;
            foreach (var state in new[] {FormWindowState.Normal, FormWindowState.Maximized}) {
                window.WindowState = state;
                await Task.Delay(80);
                window.WindowState = FormWindowState.Minimized;
                if (window.WindowState != FormWindowState.Minimized) throw new Exception("Minimize failed.");
                int expected = Activations + 1;
                await WaitForProbe(Launch());
                await CheckMessages(expected);
                if (window.WindowState != state || window.Handle != original)
                    throw new Exception("Expected " + state + ", got " + window.WindowState);
            }
        }

        internal static void CheckRestart() {
            using (var next = new SingleInstance(Name)) {
                if (!next.TryStart()) throw new Exception("The main process did not release its lock.");
            }
        }
    }
}
