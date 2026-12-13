using System;
using System.IO.MemoryMappedFiles;
using System.Runtime.InteropServices;
using System.Security.Principal;
using System.Threading;
using System.Windows.Forms;

namespace ReadCraft {
    // Share the window within one user's Windows session, even across copies
    // of the EXE. Acquire the mutex before touching the loader or WebView data.
    internal sealed class SingleInstance : IDisposable {
        internal const int ActivateMessage = 0x8000 + 0x524; // WM_APP
        const int Restore = 9; // SW_RESTORE
        readonly Mutex gate;
        readonly MemoryMappedFile mapping;
        readonly MemoryMappedViewAccessor handle;
        bool owner;

        internal SingleInstance(string applicationId) {
            string name;
            using (var identity = WindowsIdentity.GetCurrent())
                name = @"Local\" + applicationId + "." + identity.User.Value;
            gate = new Mutex(false, name + ".Instance");
            mapping = MemoryMappedFile.CreateOrOpen(name + ".Window", sizeof(long));
            handle = mapping.CreateViewAccessor(0, sizeof(long));
        }

        internal bool TryStart() {
            // Rapid launches can arrive while the first process has the mutex
            // but has not yet constructed its main window.
            for (int attempt = 0; attempt < 120; attempt++) {
                try { owner = gate.WaitOne(attempt == 0 ? 0 : 25); }
                catch (AbandonedMutexException) { owner = true; }
                if (owner) {
                    handle.Write(0, 0L);
                    return true;
                }
                var window = new IntPtr(handle.ReadInt64(0));
                uint pid;
                if (window == IntPtr.Zero || GetWindowThreadProcessId(window, out pid) == 0) continue;
                // The process just launched by Explorer can transfer foreground
                // permission to the original process. Only send a wake-up signal.
                AllowSetForegroundWindow(pid);
                if (PostMessage(window, ActivateMessage, IntPtr.Zero, IntPtr.Zero)) return false;
            }
            return false;
        }

        internal void Publish(Form form) {
            form.HandleCreated += (s,e) => handle.Write(0, form.Handle.ToInt64());
            form.HandleDestroyed += (s,e) => handle.Write(0, 0L);
            if (form.IsHandleCreated) handle.Write(0, form.Handle.ToInt64());
        }

        internal static void Activate(IntPtr main) {
            // SW_RESTORE remembers whether the minimized window was maximized.
            if (IsIconic(main)) ShowWindow(main, Restore);
            var popup = GetLastActivePopup(main);
            var target = popup != IntPtr.Zero && IsWindowVisible(popup) ? popup : main;
            if (target != main && IsIconic(target)) ShowWindow(target, Restore);
            SetForegroundWindow(target);
        }

        public void Dispose() {
            if (owner) {
                handle.Write(0, 0L);
                gate.ReleaseMutex();
            }
            handle.Dispose();
            mapping.Dispose();
            gate.Dispose();
        }

        [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr window, out uint pid);
        [DllImport("user32.dll")] static extern bool AllowSetForegroundWindow(uint pid);
        [DllImport("user32.dll")] static extern bool PostMessage(IntPtr window, int message, IntPtr wParam, IntPtr lParam);
        [DllImport("user32.dll")] static extern bool IsIconic(IntPtr window);
        [DllImport("user32.dll")] static extern bool ShowWindow(IntPtr window, int command);
        [DllImport("user32.dll")] static extern IntPtr GetLastActivePopup(IntPtr window);
        [DllImport("user32.dll")] static extern bool IsWindowVisible(IntPtr window);
        [DllImport("user32.dll")] static extern bool SetForegroundWindow(IntPtr window);
    }
}
