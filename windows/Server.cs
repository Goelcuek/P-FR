// P-FR for Windows: the file work the app page is not allowed to do itself.
// It serves the app to its window at http://127.0.0.1:<port>/ and answers the same requests as pfr.py,
// so the page (js/companion.js) works the same with either.
//
// Safety:
// - listens on 127.0.0.1 only: other computers cannot connect
// - every file request needs a random secret that only the app page receives
// - every path is kept inside the data folder you chose
// - programs and scripts (.exe, .bat, ...) are never started, only shown in Windows Explorer
//
// Written for the C# 5 compiler that comes with Windows (.NET Framework 4), so no newer syntax.
using System;
using System.Collections.Generic;
using System.Globalization;
using System.IO;
using System.IO.Compression;
using System.Net;
using System.Net.Sockets;
using System.Security.Cryptography;
using System.Text;
using System.Threading;
using System.Web.Script.Serialization;

namespace PFR
{
    // What only the window side can do: dialogs, starting programs, closing the app
    public interface IHost
    {
        string PickFolder(string title, string initial);              // null: no dialog available, "": cancelled
        string SaveFile(string title, string name, string initialDir); // same
        void Open(string fullPath, string action);                     // "open" or "show"
        void Quit();
        void Activate();
    }

    public class ApiError : Exception
    {
        public string Name; public int Status;
        public ApiError(string msg, string name, int status) : base(msg) { Name = name; Status = status; }
        public ApiError(string msg) : this(msg, "Error", 400) { }
    }

    class Job
    {
        public int Done, Total; public bool Finished; public List<string> Failed = new List<string>();
    }

    public class Server
    {
        public const int Version = 2;
        public static readonly int[] Ports = { 47815, 47816, 47817, 47818, 47819, 47820 };
        static readonly string[] StaticFiles = { "index.html", "icon.svg", "manifest.webmanifest" };
        static readonly string[] StaticDirs = { "css", "js" };
        static readonly HashSet<string> Blocked = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
        static readonly HashSet<string> NoCopy = new HashSet<string>(StringComparer.OrdinalIgnoreCase) { "thumbs.db", "desktop.ini" };
        static readonly bool Win = Path.DirectorySeparatorChar == '\\';
        static readonly StringComparison PathCmp = Win ? StringComparison.OrdinalIgnoreCase : StringComparison.Ordinal;

        static Server()
        {
            foreach (string e in (".exe .com .bat .cmd .ps1 .psm1 .psd1 .ps1xml .vbs .vbe .js .jse .wsf .wsh .msi .msp .mst .scr .hta .cpl " +
                ".lnk .reg .jar .pif .url .scf .inf .dll .sys .appref-ms .application .msc .gadget .settingcontent-ms .chm " +
                ".library-ms .search-ms .diagcab .appx .msix .appinstaller .xll .xla .xlam .iso .img .vhd .vhdx .py .pyw").Split(' '))
                Blocked.Add(e);
        }

        public readonly string Token;
        public readonly string AppDir;
        public int Port;
        public DateTime LastSeen = DateTime.UtcNow;
        public IHost Host;

        TcpListener listener;
        readonly string configPath;
        Dictionary<string, object> cfg;
        readonly object cfgLock = new object();
        readonly Dictionary<string, Job> jobs = new Dictionary<string, Job>();
        readonly JavaScriptSerializer json = new JavaScriptSerializer();

        public Server(string appDir, string configPath, IHost host)
        {
            AppDir = Path.GetFullPath(appDir);
            this.configPath = configPath;
            Host = host;
            json.MaxJsonLength = int.MaxValue;
            byte[] b = new byte[24];
            using (RandomNumberGenerator rng = RandomNumberGenerator.Create()) rng.GetBytes(b);
            Token = Convert.ToBase64String(b).Replace('+', '-').Replace('/', '_').TrimEnd('=');
            cfg = LoadConfig();
        }

        public static string DefaultConfigPath()
        {
            string env = Environment.GetEnvironmentVariable("PFR_CONFIG");
            if (!string.IsNullOrEmpty(env)) return env;
            return Path.Combine(Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.ApplicationData), "P-FR"), "companion.json");
        }

        // ------------------------------------------------------------ config
        Dictionary<string, object> LoadConfig()
        {
            try { return json.Deserialize<Dictionary<string, object>>(File.ReadAllText(configPath, Encoding.UTF8)) ?? new Dictionary<string, object>(); }
            catch { return new Dictionary<string, object>(); }
        }
        void SaveConfig()
        {
            lock (cfgLock)
            {
                Directory.CreateDirectory(Path.GetDirectoryName(configPath));
                File.WriteAllText(configPath, json.Serialize(cfg), new UTF8Encoding(false));
            }
        }
        public string Cfg(string key)
        {
            lock (cfgLock) { object v; return cfg.TryGetValue(key, out v) && v != null ? v.ToString() : null; }
        }
        public void SetCfg(string key, object value)
        {
            lock (cfgLock) { if (value == null) cfg.Remove(key); else cfg[key] = value; }
            SaveConfig();
        }

        // ------------------------------------------------------------ paths
        string Root()
        {
            string r = Cfg("root");
            if (string.IsNullOrEmpty(r) || !Directory.Exists(r)) throw new ApiError("The data folder is not set or cannot be reached", "NotFoundError", 404);
            return Path.GetFullPath(r).TrimEnd('\\', '/');
        }

        static bool Inside(string bas, string p)
        {
            bas = bas.TrimEnd('\\', '/');
            if (string.Equals(bas, p.TrimEnd('\\', '/'), PathCmp)) return true;
            return p.StartsWith(bas + Path.DirectorySeparatorChar, PathCmp);
        }

        // Data-folder-relative path ("a/b.docx") -> full path, refusing anything outside the data folder
        public string Resolve(string rel)
        {
            string bas = Root();
            string full = bas;
            foreach (string part in (rel ?? "").Replace('\\', '/').Split('/'))
            {
                if (part == "" || part == ".") continue;
                if (part == ".." || part.IndexOf(':') >= 0 || part.IndexOfAny(Path.GetInvalidFileNameChars()) >= 0)
                    throw new ApiError("Refused: outside the data folder", "SecurityError", 403);
                full = Path.Combine(full, part);
            }
            full = Path.GetFullPath(full);
            if (!Inside(bas, full)) throw new ApiError("Refused: outside the data folder", "SecurityError", 403);
            return full;
        }

        string RelOf(string full)
        {
            string bas = Root();
            full = Path.GetFullPath(full).TrimEnd('\\', '/');
            if (!Inside(bas, full)) return null;
            if (full.Length <= bas.Length) return "";
            return full.Substring(bas.Length + 1).Replace('\\', '/');
        }

        static string FreePath(string full, bool isDir)
        {
            if (!File.Exists(full) && !Directory.Exists(full)) return full;
            string stem = isDir ? full : Path.Combine(Path.GetDirectoryName(full), Path.GetFileNameWithoutExtension(full));
            string ext = isDir ? "" : Path.GetExtension(full);
            int k = 2;
            while (File.Exists(stem + " (" + k + ")" + ext) || Directory.Exists(stem + " (" + k + ")" + ext)) k++;
            return stem + " (" + k + ")" + ext;
        }

        static string Clean(string p)
        {
            p = (p ?? "").Trim().Trim('"');
            if (p.Length == 0) return p;
            try { return Path.GetFullPath(p); } catch { return p; }
        }

        static long Ms(DateTime utc) { return (long)(utc - new DateTime(1970, 1, 1, 0, 0, 0, DateTimeKind.Utc)).TotalMilliseconds; }

        static string NameOf(string path)
        {
            string n = Path.GetFileName(path.TrimEnd('\\', '/'));
            return string.IsNullOrEmpty(n) ? path : n;
        }

        static bool Skip(string name) { return name.StartsWith("~$") || NoCopy.Contains(name); }

        static void Files(string dir, List<string> outList, bool copying)
        {
            string[] fs, ds;
            try { fs = Directory.GetFiles(dir); ds = Directory.GetDirectories(dir); } catch { return; }
            Array.Sort(fs, StringComparer.OrdinalIgnoreCase); Array.Sort(ds, StringComparer.OrdinalIgnoreCase);
            foreach (string f in fs) if (!copying || !Skip(Path.GetFileName(f))) outList.Add(f);
            foreach (string d in ds)
            {
                if (copying && Path.GetFileName(d).StartsWith(".")) continue;
                try { if ((new DirectoryInfo(d).Attributes & FileAttributes.ReparsePoint) != 0) continue; } catch { continue; }
                Files(d, outList, copying);
            }
        }

        static void DeleteTree(string dir)
        {
            foreach (string f in Directory.GetFiles(dir, "*", SearchOption.AllDirectories))
                File.SetAttributes(f, FileAttributes.Normal);
            Directory.Delete(dir, true);
        }

        void StartFile(string full, string action)
        {
            if (File.Exists(full) && Blocked.Contains(Path.GetExtension(full))) action = "show";   // never start programs or scripts
            string log = Environment.GetEnvironmentVariable("PFR_TEST_OPEN_LOG");
            if (!string.IsNullOrEmpty(log)) { File.AppendAllText(log, action + "\t" + full + "\n", new UTF8Encoding(false)); return; }
            Host.Open(full, action);
        }

        // ------------------------------------------------------------ API
        static string S(Dictionary<string, object> b, string k)
        {
            object v; return b != null && b.TryGetValue(k, out v) && v != null ? Convert.ToString(v, CultureInfo.InvariantCulture) : null;
        }
        static bool B(Dictionary<string, object> b, string k)
        {
            object v; return b != null && b.TryGetValue(k, out v) && v is bool && (bool)v;
        }
        static Dictionary<string, object> D(params object[] kv)
        {
            Dictionary<string, object> d = new Dictionary<string, object>();
            for (int i = 0; i + 1 < kv.Length; i += 2) d[(string)kv[i]] = kv[i + 1];
            return d;
        }

        string Home() { return Environment.GetFolderPath(Environment.SpecialFolder.UserProfile); }

        public object Api(string op, Dictionary<string, object> b)
        {
            switch (op)
            {
                case "ping":
                    return D("ok", true, "version", Version);
                case "config":
                    {
                        string r = Cfg("root") ?? "";
                        return D("root", r, "name", r.Length > 0 ? NameOf(r) : "", "reachable", r.Length > 0 && Directory.Exists(r), "user", Environment.UserName);
                    }
                case "choose-root":
                    {
                        string res = Host.PickFolder("Choose your P-FR data folder", Cfg("root") ?? Home());
                        if (res == null) return D("error", "nodialog");
                        if (res == "") return D("cancel", true);
                        return SetRoot(res);
                    }
                case "set-root":
                    return SetRoot(S(b, "path"));
                case "clear-root":
                    SetCfg("root", null);
                    return D("ok", true);
                case "stat":
                    {
                        string p = Resolve(S(b, "path"));
                        return D("kind", Directory.Exists(p) ? "dir" : File.Exists(p) ? "file" : null);
                    }
                case "list":
                    {
                        string p = Resolve(S(b, "path"));
                        if (!Directory.Exists(p)) throw new ApiError("Not found", "NotFoundError", 404);
                        List<object> outList = new List<object>();
                        foreach (FileSystemInfo e in new DirectoryInfo(p).GetFileSystemInfos())
                        {
                            try
                            {
                                bool dir = (e.Attributes & FileAttributes.Directory) != 0;
                                outList.Add(D("name", e.Name, "dir", dir, "size", dir ? 0L : ((FileInfo)e).Length, "modified", Ms(e.LastWriteTimeUtc)));
                            }
                            catch { }
                        }
                        return D("entries", outList);
                    }
                case "walk":
                    {
                        string p = Resolve(S(b, "path"));
                        List<string> fs = new List<string>();
                        if (Directory.Exists(p)) Files(p, fs, false);
                        List<object> outList = new List<object>();
                        foreach (string f in fs)
                        {
                            try { outList.Add(D("rel", f.Substring(p.TrimEnd('\\', '/').Length + 1).Replace('\\', '/'), "size", new FileInfo(f).Length)); } catch { }
                        }
                        return D("files", outList);
                    }
                case "mkdir":
                    Directory.CreateDirectory(Resolve(S(b, "path")));
                    return D("ok", true);
                case "remove":
                    {
                        string p = Resolve(S(b, "path"));
                        if (string.Equals(p, Root(), PathCmp)) throw new ApiError("Refused", "SecurityError", 403);
                        if (Directory.Exists(p)) { if (B(b, "recursive")) DeleteTree(p); else Directory.Delete(p); }
                        else if (File.Exists(p)) { File.SetAttributes(p, FileAttributes.Normal); File.Delete(p); }
                        return D("ok", true);
                    }
                case "move":
                    {
                        string src = Resolve(S(b, "src")), dest = Resolve(S(b, "dest"));
                        bool isDir = Directory.Exists(src);
                        if (!isDir && !File.Exists(src)) throw new ApiError("Not found", "NotFoundError", 404);
                        bool sameName = string.Equals(src, dest, StringComparison.OrdinalIgnoreCase);
                        if ((File.Exists(dest) || Directory.Exists(dest)) && !sameName) throw new ApiError("Already exists", "InvalidModificationError", 409);
                        if (src == dest) return D("ok", true);
                        Directory.CreateDirectory(Path.GetDirectoryName(dest));
                        if (sameName)
                        {
                            // Only the letter case changes: Windows needs a detour through another name
                            string tmp = src + ".pfr-rename";
                            if (isDir) { Directory.Move(src, tmp); Directory.Move(tmp, dest); } else { File.Move(src, tmp); File.Move(tmp, dest); }
                        }
                        else if (isDir) Directory.Move(src, dest);
                        else File.Move(src, dest);
                        return D("ok", true);
                    }
                case "open":
                    {
                        string p = Resolve(S(b, "path"));
                        if (!File.Exists(p) && !Directory.Exists(p)) throw new ApiError("Not found", "NotFoundError", 404);
                        StartFile(p, S(b, "action") ?? "open");
                        return D("ok", true);
                    }
                case "pick-folder":
                    {
                        string res;
                        if (!string.IsNullOrEmpty(S(b, "path")))
                        {
                            // Typed in the app, or a folder dropped on the window
                            res = Clean(S(b, "path"));
                            if (!Directory.Exists(res)) throw new ApiError("That folder does not exist: " + res, "NotFoundError", 404);
                        }
                        else
                        {
                            res = Host.PickFolder(S(b, "title") ?? "Choose a folder", Cfg("lastPick") ?? Cfg("root") ?? Home());
                            if (res == null) return D("error", "nodialog");
                            if (res == "") return D("cancel", true);
                            SetCfg("lastPick", res);
                        }
                        return D("abs", res, "name", NameOf(res), "rel", Cfg("root") != null ? RelOf(res) : null);
                    }
                case "import":
                    {
                        string src = Clean(S(b, "abs"));
                        bool one = File.Exists(src);
                        if (!one && !Directory.Exists(src)) throw new ApiError("Folder not found", "NotFoundError", 404);
                        string dest = FreePath(Resolve(S(b, "dest")), !one);
                        if (!one && Inside(src.TrimEnd('\\', '/'), dest)) throw new ApiError("Cannot copy a folder into itself", "InvalidModificationError", 409);
                        string id = Guid.NewGuid().ToString("N");
                        Job job = new Job();
                        lock (jobs) jobs[id] = job;
                        Thread t = new Thread(delegate () { CopyJob(src, dest, one, job); });
                        t.IsBackground = true; t.Start();
                        return D("job", id, "dest", RelOf(dest));
                    }
                case "job":
                    {
                        Job j;
                        lock (jobs) jobs.TryGetValue(S(b, "id") ?? "", out j);
                        if (j == null) throw new ApiError("Unknown job", "NotFoundError", 404);
                        lock (j) return D("done", j.Done, "total", j.Total, "failed", new List<string>(j.Failed), "finished", j.Finished);
                    }
                case "zip":
                    return Zip(b);
                case "busy":
                    return D("jobs", RunningJobs());
                case "quit":
                    Host.Quit();
                    return D("ok", true);
            }
            throw new ApiError("Unknown request", "Error", 404);
        }

        public int RunningJobs()
        {
            int n = 0;
            lock (jobs) foreach (Job j in jobs.Values) if (!j.Finished) n++;
            return n;
        }

        Dictionary<string, object> SetRoot(string path)
        {
            path = Clean(path);
            if (path.Length == 0 || !Directory.Exists(path)) throw new ApiError("That folder does not exist: " + path, "NotFoundError", 404);
            SetCfg("root", path);
            return D("root", path, "name", NameOf(path));
        }

        void CopyJob(string src, string dest, bool one, Job job)
        {
            try
            {
                List<string> fs = new List<string>();
                if (one) fs.Add(src); else Files(src, fs, true);
                lock (job) job.Total = fs.Count;
                if (!one) Directory.CreateDirectory(dest);
                string bas = src.TrimEnd('\\', '/');
                foreach (string f in fs)
                {
                    try
                    {
                        string outPath = one ? dest : Path.Combine(dest, f.Substring(bas.Length + 1));
                        Directory.CreateDirectory(Path.GetDirectoryName(outPath));
                        File.Copy(f, outPath, true);
                        File.SetAttributes(outPath, File.GetAttributes(outPath) & ~FileAttributes.ReadOnly);
                    }
                    catch (Exception e) { lock (job) job.Failed.Add(Path.GetFileName(f) + ": " + e.Message); }
                    lock (job) job.Done++;
                }
            }
            catch (Exception e) { lock (job) job.Failed.Add(e.Message); }
            lock (job) job.Finished = true;
        }

        object Zip(Dictionary<string, object> b)
        {
            List<string[]> items = new List<string[]>();
            object raw;
            if (b != null && b.TryGetValue("items", out raw) && raw is System.Collections.IEnumerable)
                foreach (object o in (System.Collections.IEnumerable)raw)
                {
                    Dictionary<string, object> i = o as Dictionary<string, object>;
                    if (i != null) items.Add(new string[] { Resolve(S(i, "path")), S(i, "top") ?? "" });
                }
            string name = S(b, "name") ?? "Files.zip";
            string res = S(b, "to");      // tests only: skip the dialog
            if (string.IsNullOrEmpty(res) || Environment.GetEnvironmentVariable("PFR_TEST_OPEN_LOG") == null)
            {
                res = Host.SaveFile("Save ZIP", name, Cfg("lastZip") ?? Environment.GetFolderPath(Environment.SpecialFolder.Desktop));
                if (res == null) return D("error", "nodialog");
                if (res == "") return D("cancel", true);
            }
            SetCfg("lastZip", Path.GetDirectoryName(res));
            int n = 0;
            string tmp = res + ".pfr-part";
            using (FileStream fsOut = new FileStream(tmp, FileMode.Create, FileAccess.Write))
            using (ZipArchive z = new ZipArchive(fsOut, ZipArchiveMode.Create))
            {
                foreach (string[] it in items)
                {
                    string full = it[0], top = it[1];
                    if (Directory.Exists(full))
                    {
                        List<string> fs = new List<string>();
                        Files(full, fs, false);
                        string bas = full.TrimEnd('\\', '/');
                        foreach (string f in fs)
                        {
                            if (Path.GetFileName(f).StartsWith("~$")) continue;
                            AddToZip(z, f, (top.Length > 0 ? top + "/" : "") + f.Substring(bas.Length + 1).Replace('\\', '/'));
                            n++;
                        }
                    }
                    else if (File.Exists(full)) { AddToZip(z, full, top.Length > 0 ? top : Path.GetFileName(full)); n++; }
                }
            }
            if (File.Exists(res)) File.Delete(res);
            File.Move(tmp, res);
            return D("saved", res, "name", Path.GetFileName(res), "n", n);
        }

        static void AddToZip(ZipArchive z, string file, string entryName)
        {
            ZipArchiveEntry e = z.CreateEntry(entryName, CompressionLevel.Fastest);
            try { e.LastWriteTime = File.GetLastWriteTime(file); } catch { }
            using (Stream o = e.Open())
            using (FileStream i = new FileStream(file, FileMode.Open, FileAccess.Read, FileShare.ReadWrite | FileShare.Delete))
                i.CopyTo(o, 1 << 20);
        }

        // ------------------------------------------------------------ HTTP
        public bool Start()
        {
            string fixedPort = Environment.GetEnvironmentVariable("PFR_PORT");
            int[] ports = string.IsNullOrEmpty(fixedPort) ? Ports : new int[] { int.Parse(fixedPort) };
            foreach (int p in ports)
            {
                try
                {
                    TcpListener l = new TcpListener(IPAddress.Loopback, p);
                    l.ExclusiveAddressUse = true;
                    l.Start();
                    listener = l; Port = p;
                    break;
                }
                catch (SocketException) { }
            }
            if (listener == null) return false;
            Thread t = new Thread(AcceptLoop);
            t.IsBackground = true; t.Start();
            return true;
        }

        public string Url { get { return "http://127.0.0.1:" + Port + "/"; } }

        void AcceptLoop()
        {
            while (true)
            {
                TcpClient c;
                try { c = listener.AcceptTcpClient(); } catch { return; }
                ThreadPool.QueueUserWorkItem(delegate (object o) { Serve((TcpClient)o); }, c);
            }
        }

        class Request
        {
            public string Method, Path, Query;
            public Dictionary<string, string> Headers = new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase);
            public long Length;
            public Stream Body;
            public string Header(string k) { string v; return Headers.TryGetValue(k, out v) ? v : null; }
            public string Param(string k)
            {
                foreach (string kv in (Query ?? "").Split('&'))
                {
                    int i = kv.IndexOf('=');
                    string key = i < 0 ? kv : kv.Substring(0, i);
                    if (Uri.UnescapeDataString(key.Replace('+', ' ')) == k)
                        return i < 0 ? "" : Uri.UnescapeDataString(kv.Substring(i + 1).Replace('+', ' '));
                }
                return null;
            }
        }

        // Reads one line of the request head (ASCII, ends with CRLF)
        static string ReadLine(Stream s)
        {
            StringBuilder sb = new StringBuilder();
            while (true)
            {
                int c = s.ReadByte();
                if (c < 0) return sb.Length > 0 ? sb.ToString() : null;
                if (c == '\n') break;
                if (c != '\r') sb.Append((char)c);
                if (sb.Length > 16384) throw new IOException("Header too long");
            }
            return sb.ToString();
        }

        void Serve(TcpClient c)
        {
            using (c)
            {
                try
                {
                    c.NoDelay = true;
                    NetworkStream ns = c.GetStream();
                    ns.ReadTimeout = 120000;
                    BufferedStream bs = new BufferedStream(ns, 65536);
                    while (true)
                    {
                        string line = ReadLine(bs);
                        if (line == null) return;
                        if (line.Length == 0) continue;
                        string[] parts = line.Split(' ');
                        if (parts.Length < 3) return;
                        Request r = new Request();
                        r.Method = parts[0].ToUpperInvariant();
                        string target = parts[1];
                        int q = target.IndexOf('?');
                        r.Path = q < 0 ? target : target.Substring(0, q);
                        r.Query = q < 0 ? "" : target.Substring(q + 1);
                        string h;
                        while (!string.IsNullOrEmpty(h = ReadLine(bs)))
                        {
                            int i = h.IndexOf(':');
                            if (i > 0) r.Headers[h.Substring(0, i).Trim()] = h.Substring(i + 1).Trim();
                        }
                        if (r.Header("Transfer-Encoding") != null) { Send(bs, 411, D("error", "Length required"), true); return; }
                        long.TryParse(r.Header("Content-Length") ?? "0", out r.Length);
                        r.Body = new LimitedStream(bs, r.Length);
                        bool close = string.Equals(r.Header("Connection"), "close", StringComparison.OrdinalIgnoreCase);
                        Handle(r, bs, close);
                        ((LimitedStream)r.Body).Drain();
                        bs.Flush();
                        if (close) return;
                    }
                }
                catch (IOException) { }
                catch (ObjectDisposedException) { }
                catch (Exception e) { Log(e); }
            }
        }

        // Start-up steps go into the same log, so a problem can be traced afterwards
        public static void Note(string text)
        {
            try
            {
                string dir = Path.GetDirectoryName(DefaultConfigPath());
                Directory.CreateDirectory(dir);
                File.AppendAllText(Path.Combine(dir, "companion.log"), DateTime.Now.ToString("yyyy-MM-dd HH:mm:ss ") + text + "\r\n", Encoding.UTF8);
            }
            catch { }
        }

        public static void Log(Exception e)
        {
            try
            {
                string dir = Path.GetDirectoryName(DefaultConfigPath());
                Directory.CreateDirectory(dir);
                File.AppendAllText(Path.Combine(dir, "companion.log"), DateTime.Now.ToString("yyyy-MM-dd HH:mm:ss ") + e + "\n", Encoding.UTF8);
            }
            catch { }
        }

        bool AllowedHost(Request r)
        {
            string host = r.Header("Host") ?? "";
            int i = host.LastIndexOf(':');
            if (i > 0 && host.IndexOf(']') < i) host = host.Substring(0, i);
            return host == "127.0.0.1" || host == "localhost";   // stops other sites reaching us through DNS tricks
        }

        bool Authorised(Request r)
        {
            string origin = r.Header("Origin");
            if (!string.IsNullOrEmpty(origin))
            {
                Uri u;
                if (!Uri.TryCreate(origin, UriKind.Absolute, out u) || (u.Host != "127.0.0.1" && u.Host != "localhost")) return false;
            }
            string t = r.Header("X-PFR-Token") ?? "";
            if (t.Length != Token.Length) return false;
            int diff = 0;
            for (int i = 0; i < t.Length; i++) diff |= t[i] ^ Token[i];
            return diff == 0;
        }

        void Handle(Request r, Stream o, bool close)
        {
            LastSeen = DateTime.UtcNow;
            if (!AllowedHost(r)) { Send(o, 403, D("error", "Forbidden"), close); return; }
            if (r.Path == "/activate" && r.Method == "POST") { Host.Activate(); Send(o, 200, D("ok", true), close); return; }
            if (r.Path.StartsWith("/api/") && !Authorised(r)) { Send(o, 403, D("error", "Forbidden", "name", "SecurityError"), close); return; }
            try
            {
                if (r.Path == "/api/file")
                {
                    if (r.Method == "GET" || r.Method == "HEAD") { GetFile(r, o, close); return; }
                    if (r.Method == "PUT") { PutFile(r, o, close); return; }
                    throw new ApiError("Unknown request", "Error", 404);
                }
                if (r.Path.StartsWith("/api/"))
                {
                    if (r.Method != "POST") throw new ApiError("Unknown request", "Error", 404);
                    Dictionary<string, object> body = null;
                    if (r.Length > 0)
                    {
                        string text = new StreamReader(r.Body, Encoding.UTF8).ReadToEnd();
                        body = json.Deserialize<Dictionary<string, object>>(text);
                    }
                    Send(o, 200, Api(r.Path.Substring(5), body ?? new Dictionary<string, object>()), close);
                    return;
                }
                if (r.Method != "GET" && r.Method != "HEAD") throw new ApiError("Unknown request", "Error", 404);
                Static(r, o, close);
            }
            catch (ApiError e) { Send(o, e.Status, D("error", e.Message, "name", e.Name), close); }
            catch (FileNotFoundException e) { Send(o, 404, D("error", e.Message, "name", "NotFoundError"), close); }
            catch (DirectoryNotFoundException e) { Send(o, 404, D("error", e.Message, "name", "NotFoundError"), close); }
            catch (UnauthorizedAccessException e) { Send(o, 403, D("error", e.Message, "name", "NotAllowedError"), close); }
            catch (IOException e) { if (e.GetType() != typeof(IOException) || !(e.InnerException is SocketException)) Send(o, 500, D("error", e.Message, "name", "Error"), close); else throw; }
            catch (ArgumentException e) { Send(o, 400, D("error", e.Message, "name", "Error"), close); }
            catch (InvalidOperationException e) { Send(o, 400, D("error", e.Message, "name", "Error"), close); }
        }

        static string Reason(int code)
        {
            switch (code)
            {
                case 200: return "OK"; case 400: return "Bad Request"; case 403: return "Forbidden"; case 404: return "Not Found";
                case 409: return "Conflict"; case 411: return "Length Required"; default: return "Error";
            }
        }

        void Head(Stream o, int code, string ctype, long length, bool close, string extra)
        {
            StringBuilder sb = new StringBuilder();
            sb.Append("HTTP/1.1 ").Append(code).Append(' ').Append(Reason(code)).Append("\r\n");
            sb.Append("Server: P-FR\r\nContent-Type: ").Append(ctype).Append("\r\n");
            sb.Append("Content-Length: ").Append(length).Append("\r\nCache-Control: no-store\r\n");
            sb.Append("X-Content-Type-Options: nosniff\r\n");
            if (extra != null) sb.Append(extra);
            if (close) sb.Append("Connection: close\r\n");
            sb.Append("\r\n");
            byte[] b = Encoding.ASCII.GetBytes(sb.ToString());
            o.Write(b, 0, b.Length);
        }

        void Send(Stream o, int code, object body, bool close)
        {
            byte[] b = Encoding.UTF8.GetBytes(json.Serialize(body));
            Head(o, code, "application/json", b.Length, close, null);
            o.Write(b, 0, b.Length);
        }

        void SendBytes(Stream o, string ctype, byte[] b, bool head, bool close)
        {
            Head(o, 200, ctype, b.Length, close, null);
            if (!head) o.Write(b, 0, b.Length);
        }

        static readonly Dictionary<string, string> Types = new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase)
        {
            { ".html", "text/html; charset=utf-8" }, { ".css", "text/css; charset=utf-8" }, { ".js", "text/javascript; charset=utf-8" },
            { ".svg", "image/svg+xml" }, { ".json", "application/json" }, { ".webmanifest", "application/manifest+json" },
            { ".png", "image/png" }, { ".jpg", "image/jpeg" }, { ".jpeg", "image/jpeg" }, { ".gif", "image/gif" }, { ".webp", "image/webp" },
            { ".bmp", "image/bmp" }, { ".ico", "image/x-icon" }, { ".pdf", "application/pdf" }, { ".txt", "text/plain" }, { ".csv", "text/csv" },
            { ".docx", "application/vnd.openxmlformats-officedocument.wordprocessingml.document" },
            { ".xlsx", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" },
            { ".pptx", "application/vnd.openxmlformats-officedocument.presentationml.presentation" },
            { ".doc", "application/msword" }, { ".xls", "application/vnd.ms-excel" }, { ".ppt", "application/vnd.ms-powerpoint" },
            { ".zip", "application/zip" }, { ".mp4", "video/mp4" }, { ".xml", "application/xml" },
        };
        static string TypeOf(string path)
        {
            string t; return Types.TryGetValue(Path.GetExtension(path), out t) ? t : "application/octet-stream";
        }

        void GetFile(Request r, Stream o, bool close)
        {
            string full = Resolve(r.Param("path"));
            if (!File.Exists(full)) throw new ApiError("Not found", "NotFoundError", 404);
            using (FileStream f = new FileStream(full, FileMode.Open, FileAccess.Read, FileShare.ReadWrite | FileShare.Delete))
            {
                string ctype = TypeOf(full);
                if (ctype.StartsWith("text/html")) ctype = "text/plain; charset=utf-8";   // never run a stored page as part of the app
                // from: only the part after this byte (shared change logs)
                long size = f.Length, start = 0;
                long.TryParse(r.Param("from") ?? "0", out start);
                start = Math.Max(0, Math.Min(start, size));
                f.Seek(start, SeekOrigin.Begin);
                Head(o, 200, ctype, size - start, close, "X-Modified: " + Ms(File.GetLastWriteTimeUtc(full)) + "\r\nX-Size: " + size + "\r\n");
                if (r.Method != "HEAD") CopyN(f, o, size - start);
            }
        }

        static void CopyN(Stream from, Stream to, long n)
        {
            byte[] buf = new byte[1 << 20];
            int k;
            while (n > 0 && (k = from.Read(buf, 0, (int)Math.Min(buf.Length, n))) > 0) { to.Write(buf, 0, k); n -= k; }
        }

        void PutFile(Request r, Stream o, bool close)
        {
            string full = Resolve(r.Param("path"));
            Directory.CreateDirectory(Path.GetDirectoryName(full));
            if (!string.IsNullOrEmpty(r.Param("append")))
            {
                // Shared change logs: read it all first, then add it to the end in one write
                MemoryStream ms = new MemoryStream();
                CopyN(r.Body, ms, r.Length);
                if (ms.Length != r.Length) throw new ApiError("Upload interrupted");
                using (FileStream f = new FileStream(full, FileMode.Append, FileAccess.Write, FileShare.ReadWrite))
                    ms.WriteTo(f);
                Send(o, 200, D("ok", true, "size", new FileInfo(full).Length), close);
                return;
            }
            string tmp = full + ".pfr-part";
            long left = r.Length;
            using (FileStream f = new FileStream(tmp, FileMode.Create, FileAccess.Write))
            {
                byte[] buf = new byte[1 << 20];
                int n;
                while (left > 0 && (n = r.Body.Read(buf, 0, (int)Math.Min(buf.Length, left))) > 0) { f.Write(buf, 0, n); left -= n; }
            }
            if (left > 0) { File.Delete(tmp); throw new ApiError("Upload interrupted"); }
            if (File.Exists(full))
            {
                File.SetAttributes(full, FileAttributes.Normal);
                try { File.Replace(tmp, full, null); }
                catch (PlatformNotSupportedException) { File.Delete(full); File.Move(tmp, full); }
            }
            else File.Move(tmp, full);
            Send(o, 200, D("ok", true, "modified", Ms(File.GetLastWriteTimeUtc(full))), close);
        }

        void Static(Request r, Stream o, bool close)
        {
            string path = Uri.UnescapeDataString(r.Path).TrimStart('/');
            if (path == "") path = "index.html";
            string[] parts = path.Split('/');
            bool ok = Array.IndexOf(StaticFiles, path) >= 0 || (parts.Length == 2 && Array.IndexOf(StaticDirs, parts[0]) >= 0 && parts[1].Length > 0 && parts[1].IndexOf("..") < 0);
            if (!ok) throw new ApiError("Not found", "NotFoundError", 404);
            string full = Path.GetFullPath(Path.Combine(AppDir, path.Replace('/', Path.DirectorySeparatorChar)));
            if (!Inside(AppDir, full) || !File.Exists(full)) throw new ApiError("Not found", "NotFoundError", 404);
            byte[] data = File.ReadAllBytes(full);
            if (path == "index.html")
            {
                // The secret goes only into the app page; other sites cannot read it
                string tag = "<script>window.PFR_COMPANION = " + json.Serialize(D("token", Token, "version", Version, "native", Host is INativeHost)) + ";</script>";
                string html = Encoding.UTF8.GetString(data);
                int i = html.IndexOf("<head>", StringComparison.Ordinal);
                if (i >= 0) html = html.Substring(0, i + 6) + "\n  " + tag + html.Substring(i + 6);
                data = Encoding.UTF8.GetBytes(html);
            }
            SendBytes(o, TypeOf(full), data, r.Method == "HEAD", close);
        }

        // Is P-FR already running on this port? Then it is asked to show its window.
        public static bool ActivateRunning()
        {
            foreach (int p in Ports)
            {
                try
                {
                    using (TcpClient c = new TcpClient())
                    {
                        IAsyncResult ar = c.BeginConnect(IPAddress.Loopback, p, null, null);
                        if (!ar.AsyncWaitHandle.WaitOne(400) || !c.Connected) continue;
                        c.EndConnect(ar);
                        NetworkStream s = c.GetStream();
                        s.ReadTimeout = 2000;
                        byte[] req = Encoding.ASCII.GetBytes("POST /activate HTTP/1.1\r\nHost: 127.0.0.1\r\nContent-Length: 0\r\nConnection: close\r\n\r\n");
                        s.Write(req, 0, req.Length);
                        byte[] buf = new byte[512];
                        int n = s.Read(buf, 0, buf.Length);
                        string head = Encoding.ASCII.GetString(buf, 0, n);
                        if (head.StartsWith("HTTP/1.1 200") && head.Contains("Server: P-FR")) return true;
                    }
                }
                catch { }
            }
            return false;
        }
    }

    // The app window is a real Windows window (not a browser): it can hand over dropped folders' paths
    public interface INativeHost { }

    // Reads at most the request body, so the next request on the connection starts in the right place
    class LimitedStream : Stream
    {
        readonly Stream inner; long left;
        public LimitedStream(Stream s, long length) { inner = s; left = length; }
        public override int Read(byte[] buffer, int offset, int count)
        {
            if (left <= 0) return 0;
            int n = inner.Read(buffer, offset, (int)Math.Min(count, left));
            if (n <= 0) throw new IOException("Connection closed during upload");
            left -= n; return n;
        }
        public void Drain() { byte[] b = new byte[65536]; while (left > 0 && Read(b, 0, b.Length) > 0) { } }
        public override bool CanRead { get { return true; } }
        public override bool CanSeek { get { return false; } }
        public override bool CanWrite { get { return false; } }
        public override long Length { get { throw new NotSupportedException(); } }
        public override long Position { get { throw new NotSupportedException(); } set { throw new NotSupportedException(); } }
        public override void Flush() { }
        public override long Seek(long o, SeekOrigin s) { throw new NotSupportedException(); }
        public override void SetLength(long v) { throw new NotSupportedException(); }
        public override void Write(byte[] b, int o, int c) { throw new NotSupportedException(); }
    }
}
