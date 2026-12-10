// Test entry for Linux/mono: runs the same server without a window (not part of the Windows build).
using System;
using System.IO;
using System.Threading;

namespace PFR
{
    class NativeTestHost : TestHost, INativeHost { }

    class TestHost : IHost
    {
        public string PickFolder(string title, string initial) { return null; }
        public string SaveFile(string title, string name, string initialDir) { return null; }
        public void Open(string fullPath, string action) { Console.WriteLine("open " + action + " " + fullPath); }
        public void Quit() { Console.WriteLine("quit"); }
        public void Activate() { Console.WriteLine("activate"); }

        static void Main(string[] args)
        {
            Server s = new Server(args.Length > 0 ? args[0] : ".", Server.DefaultConfigPath(),
                Environment.GetEnvironmentVariable("PFR_TEST_NATIVE") != null ? new NativeTestHost() : new TestHost());
            if (!s.Start()) { Console.WriteLine("no port"); return; }
            Console.WriteLine("P-FR test server " + s.Url);
            Thread.Sleep(Timeout.Infinite);
        }
    }
}
