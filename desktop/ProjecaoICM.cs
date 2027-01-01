// =====================================================================
// Projeção ICM v3.0 - Executável Desktop Autônomo (Servidor HTTP/SSE + UI Tray)
// =====================================================================
using System;
using System.Collections.Generic;
using System.ComponentModel;
using System.Diagnostics;
using System.Drawing;
using System.Drawing.Drawing2D;
using System.Drawing.Imaging;
using System.IO;
using System.IO.Compression;
using System.Net;
using System.Net.NetworkInformation;
using System.Net.Sockets;
using System.Reflection;
using System.Runtime.InteropServices;
using System.Security.Cryptography;
using System.Text;
using System.Text.RegularExpressions;
using System.Threading;
using System.Web.Script.Serialization;
using System.Windows.Forms;
using System.Xml;
using Microsoft.Win32;

[assembly: AssemblyTitle("Projeção ICM")]
[assembly: AssemblyDescription("Sistema de Projeção e Transmissão Litúrgica - Igreja Cristã Maranata")]
[assembly: AssemblyProduct("Projeção ICM HTML5")]
[assembly: AssemblyCompany("ICM - Leopoldina / MG")]
[assembly: AssemblyVersion("3.0.0.0")]
[assembly: AssemblyFileVersion("3.0.0.0")]

namespace ProjecaoICMDesktop
{
    public class AppBuildInfo
    {
        public string Version = "3.0";
        public string Commit = "local";
        public string CommitFull = "";
        public string Branch = "main";
        public string Source = "embedded";
    }

    public static class BuildInfoResolver
    {
        private static readonly object _lock = new object();
        private static AppBuildInfo _cached;
        private static string _cachedRoot;

        public static AppBuildInfo GetBuildInfo(string webRoot)
        {
            lock (_lock)
            {
                if (_cached != null && string.Equals(_cachedRoot ?? "", webRoot ?? "", StringComparison.OrdinalIgnoreCase))
                {
                    return _cached;
                }
                AppBuildInfo info = TryResolveFromGit(webRoot) ?? TryResolveFromJson(webRoot) ?? TryResolveFromAssembly();
                if (info == null) info = new AppBuildInfo();
                _cached = info;
                _cachedRoot = webRoot ?? "";
                return info;
            }
        }

        private static bool IsHexSha(string val)
        {
            if (string.IsNullOrEmpty(val) || val.Length < 7 || val.Length > 64) return false;
            for (int i = 0; i < val.Length; i++)
            {
                char c = val[i];
                bool ok = (c >= '0' && c <= '9') || (c >= 'a' && c <= 'f') || (c >= 'A' && c <= 'F');
                if (!ok) return false;
            }
            return true;
        }

        private static AppBuildInfo TryResolveFromGit(string webRoot)
        {
            List<string> seeds = new List<string>();
            try { seeds.Add(AppDomain.CurrentDomain.BaseDirectory); } catch { }
            try { seeds.Add(Environment.CurrentDirectory); } catch { }
            if (!string.IsNullOrEmpty(webRoot)) seeds.Add(webRoot);

            HashSet<string> visited = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
            foreach (string seed in seeds)
            {
                if (string.IsNullOrEmpty(seed)) continue;
                try
                {
                    DirectoryInfo dir = new DirectoryInfo(seed);
                    for (int depth = 0; dir != null && depth < 4; depth++, dir = dir.Parent)
                    {
                        if (!visited.Add(dir.FullName)) continue;
                        string gitDir = Path.Combine(dir.FullName, ".git");
                        string headPath = Path.Combine(gitDir, "HEAD");
                        if (!File.Exists(headPath)) continue;

                        string headRaw = File.ReadAllText(headPath, Encoding.UTF8).Trim();
                        string sha = "";
                        string branch = "main";
                        if (headRaw.StartsWith("ref:", StringComparison.OrdinalIgnoreCase))
                        {
                            string refRel = headRaw.Substring(4).Trim().Replace('/', Path.DirectorySeparatorChar);
                            string refNorm = headRaw.Substring(4).Trim();
                            if (refNorm.StartsWith("refs/heads/", StringComparison.OrdinalIgnoreCase))
                                branch = refNorm.Substring("refs/heads/".Length);
                            string refFile = Path.Combine(gitDir, refRel);
                            if (File.Exists(refFile))
                            {
                                sha = File.ReadAllText(refFile, Encoding.UTF8).Trim();
                            }
                            else
                            {
                                string packed = Path.Combine(gitDir, "packed-refs");
                                if (File.Exists(packed))
                                {
                                    foreach (string line in File.ReadAllLines(packed, Encoding.UTF8))
                                    {
                                        if (string.IsNullOrEmpty(line) || line.StartsWith("#") || line.StartsWith("^")) continue;
                                        string[] parts = line.Split(new[] { ' ' }, StringSplitOptions.RemoveEmptyEntries);
                                        if (parts.Length >= 2 && string.Equals(parts[1].Trim(), refNorm, StringComparison.Ordinal))
                                        {
                                            sha = parts[0].Trim();
                                            break;
                                        }
                                    }
                                }
                            }
                        }
                        else if (IsHexSha(headRaw))
                        {
                            sha = headRaw;
                            branch = "detached";
                        }

                        if (IsHexSha(sha))
                        {
                            return new AppBuildInfo {
                                Version = "3.0",
                                Commit = sha.Substring(0, 7).ToLowerInvariant(),
                                CommitFull = sha.ToLowerInvariant(),
                                Branch = branch,
                                Source = "git"
                            };
                        }
                    }
                }
                catch { }
            }
            return null;
        }

        private static AppBuildInfo TryResolveFromJson(string webRoot)
        {
            if (string.IsNullOrEmpty(webRoot)) return null;
            try
            {
                string jsonPath = Path.Combine(webRoot, "build_info.json");
                if (!File.Exists(jsonPath)) return null;
                JavaScriptSerializer js = new JavaScriptSerializer();
                Dictionary<string, object> d = js.Deserialize<Dictionary<string, object>>(File.ReadAllText(jsonPath, Encoding.UTF8));
                if (d == null) return null;
                AppBuildInfo info = new AppBuildInfo { Source = "build_info.json" };
                if (d.ContainsKey("version") && d["version"] != null) info.Version = d["version"].ToString();
                if (d.ContainsKey("commit") && d["commit"] != null) info.Commit = d["commit"].ToString();
                if (d.ContainsKey("commitFull") && d["commitFull"] != null) info.CommitFull = d["commitFull"].ToString();
                if (d.ContainsKey("branch") && d["branch"] != null) info.Branch = d["branch"].ToString();
                return info;
            }
            catch { return null; }
        }

        private static AppBuildInfo TryResolveFromAssembly()
        {
            try
            {
                object[] attrs = typeof(BuildInfoResolver).Assembly.GetCustomAttributes(typeof(AssemblyInformationalVersionAttribute), false);
                if (attrs != null && attrs.Length > 0)
                {
                    string raw = ((AssemblyInformationalVersionAttribute)attrs[0]).InformationalVersion ?? "";
                    string[] parts = raw.Split('+');
                    if (parts.Length >= 2 && !string.IsNullOrEmpty(parts[1]))
                    {
                        return new AppBuildInfo {
                            Version = string.IsNullOrEmpty(parts[0]) ? "3.0" : parts[0],
                            Commit = parts[1],
                            CommitFull = parts.Length >= 3 ? parts[2] : parts[1],
                            Branch = parts.Length >= 4 ? parts[3] : "main",
                            Source = "assembly"
                        };
                    }
                }
            }
            catch { }
            return null;
        }
    }

    public class ServerSettings
    {
        public int Port = 3000;
        public bool PinEnabled = true;
        public int TelaoScreenNumber = 0; // 0 = Automatico/Livre; 1,2,3... = Tela fixa no Windows
    }

    public static class ServerSettingsManager
    {
        private const string FileName = "server_settings.json";

        private static string GetAppDataPath()
        {
            return Path.Combine(
                Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),
                "ProjecaoICM",
                FileName);
        }

        private static ServerSettings TryReadFile(string filePath)
        {
            try
            {
                if (string.IsNullOrEmpty(filePath) || !File.Exists(filePath)) return null;
                string raw = File.ReadAllText(filePath, Encoding.UTF8);
                JavaScriptSerializer js = new JavaScriptSerializer();
                Dictionary<string, object> dict = js.Deserialize<Dictionary<string, object>>(raw);
                if (dict == null) return null;
                ServerSettings s = new ServerSettings();
                if (dict.ContainsKey("port"))
                {
                    int p = Convert.ToInt32(dict["port"]);
                    if (p >= 1024 && p <= 65535) s.Port = p;
                }
                if (dict.ContainsKey("pinEnabled") && dict["pinEnabled"] is bool)
                {
                    s.PinEnabled = (bool)dict["pinEnabled"];
                }
                if (dict.ContainsKey("telaoScreenNumber"))
                {
                    int sn = Convert.ToInt32(dict["telaoScreenNumber"]);
                    if (sn >= 0 && sn <= 16) s.TelaoScreenNumber = sn;
                }
                return s;
            }
            catch
            {
                return null;
            }
        }

        public static ServerSettings LoadSettings(string webRoot, bool includeAppData)
        {
            string localPath = !string.IsNullOrEmpty(webRoot) ? Path.Combine(webRoot, FileName) : null;
            string appDataPath = includeAppData ? GetAppDataPath() : null;

            bool hasLocal = !string.IsNullOrEmpty(localPath) && File.Exists(localPath);
            bool hasAppData = !string.IsNullOrEmpty(appDataPath) && File.Exists(appDataPath);

            string chosen = null;
            if (hasLocal && hasAppData)
            {
                chosen = (File.GetLastWriteTimeUtc(localPath) >= File.GetLastWriteTimeUtc(appDataPath)) ? localPath : appDataPath;
            }
            else if (hasLocal) chosen = localPath;
            else if (hasAppData) chosen = appDataPath;

            ServerSettings loaded = TryReadFile(chosen);
            return loaded ?? new ServerSettings();
        }

        public static void SaveSettings(string webRoot, int port, bool pinEnabled, bool saveToAppData)
        {
            ServerSettings existing = LoadSettings(webRoot, saveToAppData);
            SaveSettings(webRoot, port, pinEnabled, existing != null ? existing.TelaoScreenNumber : 0, saveToAppData);
        }

        public static void SaveSettings(string webRoot, int port, bool pinEnabled, int telaoScreenNumber, bool saveToAppData)
        {
            int safePort = (port >= 1024 && port <= 65535) ? port : 3000;
            int safeScreen = (telaoScreenNumber >= 0 && telaoScreenNumber <= 16) ? telaoScreenNumber : 0;
            Dictionary<string, object> payload = new Dictionary<string, object>
            {
                { "port", safePort },
                { "pinEnabled", pinEnabled },
                { "telaoScreenNumber", safeScreen },
                { "updatedAt", DateTime.UtcNow.ToString("o") }
            };
            string json = new JavaScriptSerializer().Serialize(payload);

            if (!string.IsNullOrEmpty(webRoot))
            {
                try
                {
                    if (!Directory.Exists(webRoot)) Directory.CreateDirectory(webRoot);
                    File.WriteAllText(Path.Combine(webRoot, FileName), json, Encoding.UTF8);
                }
                catch { }
            }

            if (saveToAppData)
            {
                try
                {
                    string appPath = GetAppDataPath();
                    string dir = Path.GetDirectoryName(appPath);
                    if (!Directory.Exists(dir)) Directory.CreateDirectory(dir);
                    File.WriteAllText(appPath, json, Encoding.UTF8);
                }
                catch { }
            }
        }
    }

    public class SystemFileLogger
    {
        private const int RetentionDays = 10;
        private readonly string _logPath;
        private readonly object _sync = new object();

        public SystemFileLogger(string baseDir)
        {
            string dir = string.IsNullOrEmpty(baseDir) ? AppDomain.CurrentDomain.BaseDirectory : Path.GetFullPath(baseDir);
            _logPath = Path.Combine(dir, "projecao_icm_log.txt");
        }

        public string LogPath { get { return _logPath; } }

        private static string BuildHeader(DateTime utcNow)
        {
            return "# ===== PROJECAO ICM v3.0 - LOG DO SISTEMA =====\r\n" +
                   "# LOG_CREATED_AT=" + utcNow.ToString("o") + "\r\n" +
                   "# RECYCLE_DAYS=10\r\n";
        }

        public bool RecycleIfExpired()
        {
            lock (_sync)
            {
                try
                {
                    DateTime now = DateTime.UtcNow;
                    string dir = Path.GetDirectoryName(_logPath);
                    if (!string.IsNullOrEmpty(dir) && !Directory.Exists(dir))
                        Directory.CreateDirectory(dir);

                    if (!File.Exists(_logPath))
                    {
                        File.WriteAllText(_logPath, BuildHeader(now), Encoding.UTF8);
                        return false;
                    }

                    DateTime createdAt = File.GetCreationTimeUtc(_logPath);
                    try
                    {
                        using (StreamReader sr = new StreamReader(_logPath, Encoding.UTF8))
                        {
                            for (int i = 0; i < 4; i++)
                            {
                                string line = sr.ReadLine();
                                if (line == null) break;
                                if (line.StartsWith("# LOG_CREATED_AT=", StringComparison.Ordinal))
                                {
                                    DateTime parsed;
                                    if (DateTime.TryParse(line.Substring("# LOG_CREATED_AT=".Length).Trim(), null, System.Globalization.DateTimeStyles.RoundtripKind, out parsed))
                                        createdAt = parsed.ToUniversalTime();
                                    break;
                                }
                            }
                        }
                    }
                    catch { }

                    if ((now - createdAt).TotalDays >= RetentionDays)
                    {
                        File.WriteAllText(_logPath, BuildHeader(now) + "[" + now.ToString("o") + "] [INFO] [LOGGER] Log reciclado automaticamente apos 10 dias.\r\n", Encoding.UTF8);
                        return true;
                    }
                    return false;
                }
                catch
                {
                    return false;
                }
            }
        }

        public void Write(string level, string category, string message, string details)
        {
            lock (_sync)
            {
                try
                {
                    RecycleIfExpired();
                    string lvl = string.IsNullOrEmpty(level) ? "INFO" : level.ToUpperInvariant();
                    string cat = string.IsNullOrEmpty(category) ? "SYSTEM" : category.ToUpperInvariant();
                    string msg = (message ?? "").Replace("\r", " ").Replace("\n", " ").Trim();
                    string det = string.IsNullOrEmpty(details) ? "" : (" | " + details.Replace("\r", " ").Replace("\n", " ").Trim());
                    string line = string.Format("[{0}] [{1}] [{2}] {3}{4}\r\n", DateTime.UtcNow.ToString("o"), lvl, cat, msg, det);
                    File.AppendAllText(_logPath, line, Encoding.UTF8);
                }
                catch { }
            }
        }

        public void Info(string category, string message, string details) { Write("INFO", category, message, details); }
        public void Warn(string category, string message, string details) { Write("WARN", category, message, details); }
        public void Error(string category, string message, string details) { Write("ERROR", category, message, details); }
    }

    public class UpdateCheckResult
    {
        public bool Ok;
        public bool UpdateAvailable;
        public string LocalSha;
        public string RemoteSha;
        public string CommitMessage;
        public string CommitDate;
        public string Error;
    }

    public class DbMergeSummary
    {
        public bool Ok = true;
        public string Error;
        public string TargetFile;
        public int Added;
        public int Updated;
        public int Removed;
        public int Preserved;
        public int Unchanged;
        public int DbFilesTouched;

        public void Accumulate(DbMergeSummary other)
        {
            if (other == null) return;
            Added += other.Added;
            Updated += other.Updated;
            Removed += other.Removed;
            Preserved += other.Preserved;
            Unchanged += other.Unchanged;
            DbFilesTouched += other.DbFilesTouched > 0 ? other.DbFilesTouched : 1;
        }
    }

    public class UpdateSelectionOptions
    {
        public bool UpdateAppFiles = true;
        public bool UpdateColetanea = true;
        public bool UpdateCiasAnimada = false;
        public bool UpdateCiasSemAnimacao = false;
        public bool UpdateUserDb = false;
        public bool RemoveDeletedOfficial = true;
    }

    public class UpdateApplyResult
    {
        public bool Ok;
        public int UpdatedFiles;
        public string RemoteSha;
        public bool RequiresExeSwap;
        public string Error;
        public DbMergeSummary MergeSummary;
    }

    public static class SystemUpdater
    {
        public const string GithubOwner = "chacalbl4ck";
        public const string GithubRepo = "projectionICMv2";
        public const string GithubBranch = "main";

        // Token fino armazenado criptografado com AES-256-CBC (nunca em texto plano)
        private const string EmbeddedKeyB64 = "koWk4lwjWvDWOWPIMjFOQkqunPUoL6dW33jX855osQA=";
        private const string EmbeddedIvB64 = "uI8x2JtIh9sUYWDpsxJDwQ==";
        private const string EmbeddedTokenCipherB64 = "eX8zEOjP8rM1gaMKmgjhvc4k8OYPvMxNPeHTKk+GGWpvGIeNNWiB0xtR27LgBXPisKcO9S0pxqSw8lPVSzTyYXn6ashgAmz+F9gJQiKE9Iq/s+yUhiGT67cY3JFNiJL6";

        static SystemUpdater()
        {
            try
            {
                ServicePointManager.SecurityProtocol |= (SecurityProtocolType)3072; // TLS 1.2
            }
            catch { }
        }

        public static string DecryptEmbeddedToken()
        {
            byte[] key = Convert.FromBase64String(EmbeddedKeyB64);
            byte[] iv = Convert.FromBase64String(EmbeddedIvB64);
            byte[] cipher = Convert.FromBase64String(EmbeddedTokenCipherB64);
            using (AesManaged aes = new AesManaged())
            {
                aes.KeySize = 256;
                aes.Mode = CipherMode.CBC;
                aes.Padding = PaddingMode.PKCS7;
                aes.Key = key;
                aes.IV = iv;
                using (MemoryStream ms = new MemoryStream(cipher))
                using (CryptoStream cs = new CryptoStream(ms, aes.CreateDecryptor(), CryptoStreamMode.Read))
                using (StreamReader sr = new StreamReader(cs, Encoding.UTF8))
                {
                    return sr.ReadToEnd().Trim();
                }
            }
        }

        public static string ClassifyDatabaseKey(string relPath)
        {
            if (string.IsNullOrEmpty(relPath)) return null;
            string lower = relPath.Replace('\\', '/').TrimStart('/').ToLowerInvariant();
            if (lower == "data/coletanea.db") return "coletanea";
            if (lower == "data/cias.db" || Regex.IsMatch(lower, @"^data/cias_part\d+\.db$")) return "cias_animada";
            if (lower == "data/cias_sem_animacao.db") return "cias_sem_animacao";
            if (Regex.IsMatch(lower, @"^data/user_\d+\.db$")) return "user";
            return null;
        }

        public static bool IsPreservedRelativePath(string relPath)
        {
            if (string.IsNullOrEmpty(relPath)) return true;
            string norm = relPath.Replace('\\', '/').TrimStart('/');
            if (string.IsNullOrEmpty(norm) || norm.Contains("..")) return true;
            string lower = norm.ToLowerInvariant();
            if (lower == "data/data.json") return true;
            if (lower == "data/cias.db" || Regex.IsMatch(lower, @"^data/cias_part\d+\.db$") || lower == "data/cias_sem_animacao.db" || Regex.IsMatch(lower, @"^data/user_\d+\.db$")) return true;
            if (lower == "data/coletanea.db") return false; // tratado via MergeIncomingDatabase com preservação de edições do usuário
            if (lower == "projecao_icm_log.txt") return true;
            if (lower == ".update_version.json") return true;
            if (lower == "server_settings.json") return true;
            if (lower == "updater_config.json") return true;
            if (lower == ".active_port" || lower == ".bundle_version") return true;
            if (lower.StartsWith(".git/", StringComparison.Ordinal) || lower == ".git") return true;
            return false;
        }

        public static bool ShouldProcessUpdateEntry(string relPath, UpdateSelectionOptions opts)
        {
            if (opts == null) return !IsPreservedRelativePath(relPath);
            if (string.IsNullOrEmpty(relPath)) return false;
            string norm = relPath.Replace('\\', '/').TrimStart('/');
            if (string.IsNullOrEmpty(norm) || norm.Contains("..")) return false;
            string lower = norm.ToLowerInvariant();
            if (lower == "data/data.json" || lower == "projecao_icm_log.txt" || lower == ".update_version.json" ||
                lower == "server_settings.json" || lower == "updater_config.json" || lower == ".active_port" ||
                lower == ".bundle_version" || lower.StartsWith(".git/", StringComparison.Ordinal) || lower == ".git")
                return false;

            string dbKey = ClassifyDatabaseKey(lower);
            if (dbKey != null)
            {
                if (dbKey == "coletanea") return opts.UpdateColetanea;
                if (dbKey == "cias_animada") return opts.UpdateCiasAnimada;
                if (dbKey == "cias_sem_animacao") return opts.UpdateCiasSemAnimacao;
                if (dbKey == "user") return opts.UpdateUserDb;
                return false;
            }
            if (lower.EndsWith(".db", StringComparison.Ordinal) || lower.EndsWith(".db-wal", StringComparison.Ordinal) || lower.EndsWith(".db-shm", StringComparison.Ordinal))
                return false;
            return opts.UpdateAppFiles;
        }

        private static byte[] HttpGetBytes(string url, string bearerToken, string acceptHeader)
        {
            HttpWebRequest req = (HttpWebRequest)WebRequest.Create(url);
            req.Method = "GET";
            req.UserAgent = "ProjecaoICM-Updater/3.0";
            req.Accept = string.IsNullOrEmpty(acceptHeader) ? "application/vnd.github+json" : acceptHeader;
            req.Timeout = 20000;
            req.AllowAutoRedirect = true;
            if (!string.IsNullOrEmpty(bearerToken))
            {
                req.Headers["Authorization"] = "Bearer " + bearerToken;
                req.Headers["X-GitHub-Api-Version"] = "2022-11-28";
            }
            using (HttpWebResponse resp = (HttpWebResponse)req.GetResponse())
            using (Stream rs = resp.GetResponseStream())
            using (MemoryStream ms = new MemoryStream())
            {
                byte[] buf = new byte[32768];
                int n;
                while ((n = rs.Read(buf, 0, buf.Length)) > 0)
                    ms.Write(buf, 0, n);
                return ms.ToArray();
            }
        }

        public static UpdateCheckResult CheckForUpdates(string webRoot)
        {
            UpdateCheckResult res = new UpdateCheckResult();
            try
            {
                string token = DecryptEmbeddedToken();
                string url = string.Format("https://api.github.com/repos/{0}/{1}/commits/{2}", GithubOwner, GithubRepo, GithubBranch);
                byte[] raw = HttpGetBytes(url, token, "application/vnd.github+json");
                JavaScriptSerializer js = new JavaScriptSerializer();
                Dictionary<string, object> commit = js.Deserialize<Dictionary<string, object>>(Encoding.UTF8.GetString(raw));

                string remoteSha = (commit != null && commit.ContainsKey("sha")) ? Convert.ToString(commit["sha"]) : "";
                string commitMsg = "";
                string commitDate = "";
                if (commit != null && commit.ContainsKey("commit") && commit["commit"] is Dictionary<string, object>)
                {
                    Dictionary<string, object> cInfo = (Dictionary<string, object>)commit["commit"];
                    if (cInfo.ContainsKey("message")) commitMsg = Convert.ToString(cInfo["message"]) ?? "";
                    if (cInfo.ContainsKey("committer") && cInfo["committer"] is Dictionary<string, object>)
                    {
                        Dictionary<string, object> comm = (Dictionary<string, object>)cInfo["committer"];
                        if (comm.ContainsKey("date")) commitDate = Convert.ToString(comm["date"]) ?? "";
                    }
                }

                string localSha = "";
                try
                {
                    string metaFile = Path.Combine(webRoot, ".update_version.json");
                    if (File.Exists(metaFile))
                    {
                        Dictionary<string, object> meta = js.Deserialize<Dictionary<string, object>>(File.ReadAllText(metaFile, Encoding.UTF8));
                        if (meta != null && meta.ContainsKey("sha")) localSha = Convert.ToString(meta["sha"]) ?? "";
                    }
                }
                catch { }

                res.Ok = true;
                res.LocalSha = localSha;
                res.RemoteSha = remoteSha;
                res.CommitMessage = commitMsg.Split('\n')[0].Trim();
                res.CommitDate = commitDate;
                res.UpdateAvailable = string.IsNullOrEmpty(localSha) || !string.Equals(localSha, remoteSha, StringComparison.OrdinalIgnoreCase);
                return res;
            }
            catch (Exception ex)
            {
                res.Ok = false;
                res.Error = ex.Message;
                return res;
            }
        }

        public static UpdateApplyResult DownloadAndApply(string webRoot, SystemFileLogger logger)
        {
            return DownloadAndApply(webRoot, new UpdateSelectionOptions(), logger);
        }

        public static UpdateApplyResult DownloadAndApply(string webRoot, UpdateSelectionOptions opts, SystemFileLogger logger)
        {
            if (opts == null) opts = new UpdateSelectionOptions();
            UpdateApplyResult res = new UpdateApplyResult();
            DbMergeSummary totalMerge = new DbMergeSummary();
            try
            {
                UpdateCheckResult check = CheckForUpdates(webRoot);
                if (!check.Ok)
                {
                    res.Error = check.Error;
                    return res;
                }

                string token = DecryptEmbeddedToken();
                string zipUrl = string.Format("https://api.github.com/repos/{0}/{1}/zipball/{2}", GithubOwner, GithubRepo, GithubBranch);
                byte[] zipBytes = HttpGetBytes(zipUrl, token, "application/vnd.github+json");

                string rootPrefix = Path.GetFullPath(webRoot).TrimEnd(Path.DirectorySeparatorChar) + Path.DirectorySeparatorChar;
                string liveDataDir = SqliteHymnRepository.ResolveDataDir(webRoot);
                string selfExeName = Path.GetFileName(Application.ExecutablePath);
                int updatedCount = 0;
                bool swappedExe = false;

                using (MemoryStream ms = new MemoryStream(zipBytes))
                using (ZipArchive zip = new ZipArchive(ms, ZipArchiveMode.Read))
                {
                    foreach (ZipArchiveEntry entry in zip.Entries)
                    {
                        if (string.IsNullOrEmpty(entry.Name)) continue;
                        string full = entry.FullName.Replace('\\', '/');
                        int slash = full.IndexOf('/');
                        if (slash <= 0 || slash + 1 >= full.Length) continue;
                        string rel = full.Substring(slash + 1);
                        if (!ShouldProcessUpdateEntry(rel, opts)) continue;

                        string dbKey = ClassifyDatabaseKey(rel);
                        string destPath = dbKey != null
                            ? Path.GetFullPath(Path.Combine(liveDataDir, Path.GetFileName(rel)))
                            : Path.GetFullPath(Path.Combine(webRoot, rel.Replace('/', Path.DirectorySeparatorChar)));
                        if (dbKey == null && !destPath.StartsWith(rootPrefix, StringComparison.OrdinalIgnoreCase)) continue;

                        string parent = Path.GetDirectoryName(destPath);
                        if (!Directory.Exists(parent)) Directory.CreateDirectory(parent);

                        bool isRunningExe = string.Equals(rel, selfExeName, StringComparison.OrdinalIgnoreCase);
                        string writeTarget = isRunningExe
                            ? (destPath + ".new")
                            : (dbKey != null ? (destPath + ".incoming") : destPath);
                        try
                        {
                            entry.ExtractToFile(writeTarget, true);
                            if (dbKey != null && File.Exists(writeTarget))
                            {
                                DbMergeSummary dbSum = SqliteHymnRepository.MergeIncomingDatabaseIncremental(destPath, writeTarget, opts.RemoveDeletedOfficial, logger);
                                totalMerge.Accumulate(dbSum);
                                try { File.Delete(writeTarget); } catch { }
                            }
                            updatedCount++;
                            if (isRunningExe) swappedExe = true;
                        }
                        catch (Exception ioEx)
                        {
                            if (logger != null) logger.Warn("UPDATER", "Falha ao gravar arquivo atualizado", rel + " -> " + ioEx.Message);
                        }
                    }
                }

                if (opts.UpdateAppFiles)
                {
                    string metaJson = new JavaScriptSerializer().Serialize(new Dictionary<string, object> {
                        { "sha", check.RemoteSha },
                        { "updatedAt", DateTime.UtcNow.ToString("o") }
                    });
                    File.WriteAllText(Path.Combine(webRoot, ".update_version.json"), metaJson, Encoding.UTF8);
                }

                if (logger != null)
                {
                    logger.Info("UPDATER", "Atualizacao seletiva concluida a partir do GitHub",
                        string.Format("arquivos={0}, db_add={1}, db_upd={2}, db_rem={3}, db_pres={4}, sha={5}",
                            updatedCount, totalMerge.Added, totalMerge.Updated, totalMerge.Removed, totalMerge.Preserved, check.RemoteSha));
                }

                res.Ok = true;
                res.UpdatedFiles = updatedCount;
                res.RemoteSha = check.RemoteSha;
                res.RequiresExeSwap = swappedExe;
                res.MergeSummary = totalMerge;
                return res;
            }
            catch (Exception ex)
            {
                if (logger != null) logger.Error("UPDATER", "Erro ao aplicar atualizacao do GitHub", ex.Message);
                res.Ok = false;
                res.Error = ex.Message;
                return res;
            }
        }

        public static void ScheduleRestart(string exePath, SystemFileLogger logger)
        {
            try
            {
                string dir = Path.GetDirectoryName(exePath);
                string newExe = exePath + ".new";
                string cmdArgs;
                if (File.Exists(newExe))
                {
                    cmdArgs = string.Format("/c ping 127.0.0.1 -n 3 > nul & move /y \"{0}\" \"{1}\" > nul & start \"\" \"{1}\"", newExe, exePath);
                }
                else
                {
                    cmdArgs = string.Format("/c ping 127.0.0.1 -n 3 > nul & start \"\" \"{0}\"", exePath);
                }
                ProcessStartInfo psi = new ProcessStartInfo("cmd.exe", cmdArgs);
                psi.WorkingDirectory = dir;
                psi.WindowStyle = ProcessWindowStyle.Hidden;
                psi.CreateNoWindow = true;
                Process.Start(psi);
                if (logger != null) logger.Info("UPDATER", "Reinicio agendado apos atualizacao", exePath);
            }
            catch { }
        }
    }
    public static class SqliteNative
    {
        public const int SQLITE_OK = 0;
        public const int SQLITE_ROW = 100;
        public const int SQLITE_DONE = 101;
        public const int SQLITE_OPEN_READONLY = 0x00000001;
        public const int SQLITE_OPEN_READWRITE = 0x00000002;
        public const int SQLITE_OPEN_CREATE = 0x00000004;

        [DllImport("winsqlite3.dll", CallingConvention = CallingConvention.Winapi)]
        public static extern int sqlite3_open_v2(IntPtr filenameUtf8, out IntPtr db, int flags, IntPtr vfs);

        [DllImport("winsqlite3.dll", CallingConvention = CallingConvention.Winapi)]
        public static extern int sqlite3_close_v2(IntPtr db);

        [DllImport("winsqlite3.dll", CallingConvention = CallingConvention.Winapi)]
        public static extern int sqlite3_busy_timeout(IntPtr db, int ms);

        [DllImport("winsqlite3.dll", CallingConvention = CallingConvention.Winapi)]
        public static extern IntPtr sqlite3_errmsg(IntPtr db);

        [DllImport("winsqlite3.dll", CallingConvention = CallingConvention.Winapi)]
        public static extern int sqlite3_exec(IntPtr db, IntPtr sqlUtf8, IntPtr callback, IntPtr arg, out IntPtr errMsg);

        [DllImport("winsqlite3.dll", CallingConvention = CallingConvention.Winapi)]
        public static extern int sqlite3_prepare_v2(IntPtr db, IntPtr sqlUtf8, int nByte, out IntPtr stmt, out IntPtr tail);

        [DllImport("winsqlite3.dll", CallingConvention = CallingConvention.Winapi)]
        public static extern int sqlite3_step(IntPtr stmt);

        [DllImport("winsqlite3.dll", CallingConvention = CallingConvention.Winapi)]
        public static extern int sqlite3_finalize(IntPtr stmt);

        [DllImport("winsqlite3.dll", CallingConvention = CallingConvention.Winapi)]
        public static extern int sqlite3_bind_int64(IntPtr stmt, int idx, long val);

        [DllImport("winsqlite3.dll", CallingConvention = CallingConvention.Winapi)]
        public static extern int sqlite3_bind_int(IntPtr stmt, int idx, int val);

        [DllImport("winsqlite3.dll", CallingConvention = CallingConvention.Winapi)]
        public static extern int sqlite3_bind_text(IntPtr stmt, int idx, IntPtr valUtf8, int nBytes, IntPtr destructor);

        [DllImport("winsqlite3.dll", CallingConvention = CallingConvention.Winapi)]
        public static extern int sqlite3_bind_blob(IntPtr stmt, int idx, IntPtr valBytes, int nBytes, IntPtr destructor);

        [DllImport("winsqlite3.dll", CallingConvention = CallingConvention.Winapi)]
        public static extern long sqlite3_last_insert_rowid(IntPtr db);

        [DllImport("winsqlite3.dll", CallingConvention = CallingConvention.Winapi)]
        public static extern int sqlite3_changes(IntPtr db);

        [DllImport("winsqlite3.dll", CallingConvention = CallingConvention.Winapi)]
        public static extern long sqlite3_column_int64(IntPtr stmt, int col);

        [DllImport("winsqlite3.dll", CallingConvention = CallingConvention.Winapi)]
        public static extern int sqlite3_column_int(IntPtr stmt, int col);

        [DllImport("winsqlite3.dll", CallingConvention = CallingConvention.Winapi)]
        public static extern IntPtr sqlite3_column_text(IntPtr stmt, int col);

        [DllImport("winsqlite3.dll", CallingConvention = CallingConvention.Winapi)]
        public static extern int sqlite3_column_bytes(IntPtr stmt, int col);

        [DllImport("winsqlite3.dll", CallingConvention = CallingConvention.Winapi)]
        public static extern IntPtr sqlite3_column_blob(IntPtr stmt, int col);

        [DllImport("winsqlite3.dll", CallingConvention = CallingConvention.Winapi)]
        public static extern void sqlite3_free(IntPtr ptr);

        public static IntPtr AllocUtf8(string s)
        {
            byte[] bytes = Encoding.UTF8.GetBytes(s ?? "");
            IntPtr ptr = Marshal.AllocHGlobal(bytes.Length + 1);
            if (bytes.Length > 0) Marshal.Copy(bytes, 0, ptr, bytes.Length);
            Marshal.WriteByte(ptr, bytes.Length, 0);
            return ptr;
        }

        public static IntPtr AllocUtf8WithLen(string s, out int byteLen)
        {
            byte[] bytes = Encoding.UTF8.GetBytes(s ?? "");
            byteLen = bytes.Length;
            IntPtr ptr = Marshal.AllocHGlobal(bytes.Length + 1);
            if (bytes.Length > 0) Marshal.Copy(bytes, 0, ptr, bytes.Length);
            Marshal.WriteByte(ptr, bytes.Length, 0);
            return ptr;
        }

        public static string ReadUtf8Column(IntPtr stmt, int col)
        {
            IntPtr p = sqlite3_column_text(stmt, col);
            if (p == IntPtr.Zero) return "";
            int n = sqlite3_column_bytes(stmt, col);
            if (n <= 0) return "";
            byte[] buf = new byte[n];
            Marshal.Copy(p, buf, 0, n);
            return Encoding.UTF8.GetString(buf);
        }

        public static byte[] ReadBlobColumn(IntPtr stmt, int col)
        {
            int n = sqlite3_column_bytes(stmt, col);
            if (n <= 0) return new byte[0];
            IntPtr p = sqlite3_column_blob(stmt, col);
            if (p == IntPtr.Zero) return new byte[0];
            byte[] buf = new byte[n];
            Marshal.Copy(p, buf, 0, n);
            return buf;
        }

        public static string ReadUtf8Ptr(IntPtr p)
        {
            if (p == IntPtr.Zero) return "";
            int len = 0;
            while (Marshal.ReadByte(p, len) != 0) len++;
            if (len == 0) return "";
            byte[] buf = new byte[len];
            Marshal.Copy(p, buf, 0, len);
            return Encoding.UTF8.GetString(buf);
        }
    }

    public class PptxMediaAsset
    {
        public string MimeType;
        public string Ext;
        public byte[] Data;
    }

    public class SqliteHymnRepository
    {
        public static string ForceDataDirForTests = null;
        public const long DefaultUserDbMaxBytes = 80L * 1024L * 1024L;
        private readonly string _webRoot;
        private readonly string _dataDir;
        private readonly string _dbPath;
        private readonly object _dbSync = new object();
        private long _userDbMaxBytes = DefaultUserDbMaxBytes;

        public SqliteHymnRepository(string rootDir)
        {
            _webRoot = Path.GetFullPath(rootDir);
            _dataDir = ResolveDataDir(_webRoot);
            _dbPath = Path.Combine(_dataDir, "coletanea.db");
            EnsureSchema();
        }

        public string DbPath { get { return _dbPath; } }
        public string DataDir { get { return _dataDir; } }
        public long UserDbMaxBytes { get { return _userDbMaxBytes; } set { if (value > 0) _userDbMaxBytes = value; } }

        public static string ResolveDataDir(string webRoot)
        {
            if (!string.IsNullOrEmpty(ForceDataDirForTests))
            {
                return ForceDataDirForTests;
            }
            string rootData = Path.Combine(webRoot, "data");
            try
            {
                if (Directory.Exists(rootData) &&
                    (File.Exists(Path.Combine(rootData, "coletanea.db")) || Directory.GetFiles(rootData, "*.db").Length > 0))
                {
                    return rootData;
                }
            }
            catch { }

            string exeData = Path.Combine(AppDomain.CurrentDomain.BaseDirectory, "data");
            try
            {
                if (Directory.Exists(exeData) && Directory.GetFiles(exeData, "*.db").Length > 0)
                {
                    return exeData;
                }
            }
            catch { }

            return rootData;
        }

        public List<string> ResolveCiasDbPaths()
        {
            List<string> dirs = new List<string> { _dataDir };
            string exeData = Path.Combine(AppDomain.CurrentDomain.BaseDirectory, "data");
            if (!string.Equals(Path.GetFullPath(exeData), Path.GetFullPath(_dataDir), StringComparison.OrdinalIgnoreCase))
                dirs.Add(exeData);
            string baseDir = AppDomain.CurrentDomain.BaseDirectory;
            if (!string.Equals(Path.GetFullPath(baseDir), Path.GetFullPath(_dataDir), StringComparison.OrdinalIgnoreCase))
                dirs.Add(baseDir);

            List<string> found = new List<string>();
            HashSet<string> seen = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
            foreach (string dir in dirs)
            {
                if (string.IsNullOrEmpty(dir) || !Directory.Exists(dir)) continue;
                try
                {
                    string[] parts = Directory.GetFiles(dir, "cias_part*.db");
                    Array.Sort(parts, delegate(string a, string b)
                    {
                        int na = ParseSuffixInt(Path.GetFileNameWithoutExtension(a), "cias_part");
                        int nb = ParseSuffixInt(Path.GetFileNameWithoutExtension(b), "cias_part");
                        return na != nb ? na.CompareTo(nb) : string.Compare(a, b, StringComparison.OrdinalIgnoreCase);
                    });
                    foreach (string p in parts)
                    {
                        string fp = Path.GetFullPath(p);
                        if (seen.Add(fp)) found.Add(fp);
                    }
                    string mono = Path.Combine(dir, "cias.db");
                    if (File.Exists(mono))
                    {
                        string fp = Path.GetFullPath(mono);
                        if (seen.Add(fp)) found.Add(fp);
                    }
                    string semAnim = Path.Combine(dir, "cias_sem_animacao.db");
                    if (File.Exists(semAnim))
                    {
                        string fp = Path.GetFullPath(semAnim);
                        if (seen.Add(fp)) found.Add(fp);
                    }
                }
                catch { }
                if (found.Count > 0) break;
            }
            return found;
        }

        public List<string> ResolveUserDbPaths()
        {
            List<KeyValuePair<int, string>> list = new List<KeyValuePair<int, string>>();
            if (!Directory.Exists(_dataDir)) return new List<string>();
            try
            {
                foreach (string f in Directory.GetFiles(_dataDir, "user_*.db"))
                {
                    int idx = ParseSuffixInt(Path.GetFileNameWithoutExtension(f), "user_");
                    if (idx > 0) list.Add(new KeyValuePair<int, string>(idx, Path.GetFullPath(f)));
                }
                list.Sort(delegate(KeyValuePair<int, string> a, KeyValuePair<int, string> b)
                {
                    return a.Key.CompareTo(b.Key);
                });
            }
            catch { }
            List<string> res = new List<string>(list.Count);
            foreach (KeyValuePair<int, string> kv in list) res.Add(kv.Value);
            return res;
        }

        private static int ParseSuffixInt(string name, string prefix)
        {
            if (string.IsNullOrEmpty(name) || !name.StartsWith(prefix, StringComparison.OrdinalIgnoreCase)) return 0;
            int n;
            return int.TryParse(name.Substring(prefix.Length), out n) ? n : 0;
        }

        private IntPtr OpenOrCreateDbAt(string path)
        {
            string dir = Path.GetDirectoryName(path);
            if (!string.IsNullOrEmpty(dir) && !Directory.Exists(dir)) Directory.CreateDirectory(dir);
            IntPtr pPath = SqliteNative.AllocUtf8(path);
            IntPtr db;
            try
            {
                int rc = SqliteNative.sqlite3_open_v2(pPath, out db, SqliteNative.SQLITE_OPEN_READWRITE | SqliteNative.SQLITE_OPEN_CREATE, IntPtr.Zero);
                if (rc != SqliteNative.SQLITE_OK)
                {
                    string err = db != IntPtr.Zero ? SqliteNative.ReadUtf8Ptr(SqliteNative.sqlite3_errmsg(db)) : ("code " + rc);
                    if (db != IntPtr.Zero) SqliteNative.sqlite3_close_v2(db);
                    throw new Exception("Falha ao abrir SQLite (" + path + "): " + err);
                }
                SqliteNative.sqlite3_busy_timeout(db, 5000);
                try { ExecSql(db, "PRAGMA cache_size = -8000; PRAGMA temp_store = MEMORY;"); } catch { }
                return db;
            }
            finally
            {
                Marshal.FreeHGlobal(pPath);
            }
        }

        private void EnsureSchemaOnDb(IntPtr db)
        {
            ExecSql(db,
                "PRAGMA foreign_keys = ON;" +
                "CREATE TABLE IF NOT EXISTS app_meta (key TEXT PRIMARY KEY, value TEXT NOT NULL);" +
                "CREATE TABLE IF NOT EXISTS collections (" +
                "id INTEGER PRIMARY KEY AUTOINCREMENT, slug TEXT UNIQUE NOT NULL, name TEXT NOT NULL, edition TEXT, " +
                "is_primary INTEGER NOT NULL DEFAULT 0, sort_order INTEGER NOT NULL DEFAULT 0, updated_at TEXT NOT NULL);" +
                "CREATE TABLE IF NOT EXISTS hymns (" +
                "id INTEGER PRIMARY KEY AUTOINCREMENT, collection_id INTEGER NOT NULL, uid TEXT UNIQUE NOT NULL, number TEXT, " +
                "title TEXT NOT NULL, norm_title TEXT NOT NULL, slide_count INTEGER NOT NULL DEFAULT 0, " +
                "has_chorus INTEGER NOT NULL DEFAULT 0, has_final INTEGER NOT NULL DEFAULT 0, has_repeats INTEGER NOT NULL DEFAULT 0, " +
                "is_custom_edited INTEGER NOT NULL DEFAULT 0, source TEXT NOT NULL DEFAULT 'system', sort_order INTEGER NOT NULL DEFAULT 0, " +
                "updated_at TEXT NOT NULL, FOREIGN KEY (collection_id) REFERENCES collections(id) ON DELETE CASCADE);" +
                "CREATE TABLE IF NOT EXISTS hymn_slides (" +
                "id INTEGER PRIMARY KEY AUTOINCREMENT, hymn_id INTEGER NOT NULL, slide_index INTEGER NOT NULL, " +
                "slide_role TEXT NOT NULL DEFAULT 'verse', slide_label TEXT, raw_text TEXT NOT NULL, " +
                "rendered_html TEXT NOT NULL, annotations_json TEXT NOT NULL DEFAULT '[]', updated_at TEXT NOT NULL, " +
                "FOREIGN KEY (hymn_id) REFERENCES hymns(id) ON DELETE CASCADE);" +
                "CREATE TABLE IF NOT EXISTS collection_assets (" +
                "id INTEGER PRIMARY KEY AUTOINCREMENT, collection_id INTEGER NOT NULL, asset_type TEXT NOT NULL, " +
                "name TEXT NOT NULL, payload_json TEXT NOT NULL, sort_order INTEGER NOT NULL DEFAULT 0, updated_at TEXT NOT NULL, " +
                "FOREIGN KEY (collection_id) REFERENCES collections(id) ON DELETE CASCADE);" +
                "CREATE TABLE IF NOT EXISTS media_assets (" +
                "hash TEXT PRIMARY KEY, mime_type TEXT NOT NULL, ext TEXT NOT NULL, data BLOB NOT NULL);" +
                "CREATE INDEX IF NOT EXISTS idx_hymns_collection_order ON hymns(collection_id, sort_order);" +
                "CREATE INDEX IF NOT EXISTS idx_hymns_norm_title ON hymns(norm_title);" +
                "CREATE INDEX IF NOT EXISTS idx_hymns_number ON hymns(number);" +
                "CREATE INDEX IF NOT EXISTS idx_slides_hymn_order ON hymn_slides(hymn_id, slide_index);"
            );
        }

        private IntPtr OpenWritableUserShardDb(out int shardIndex, out string shardPath)
        {
            List<string> existing = ResolveUserDbPaths();
            int nextIdx = 1;
            string chosenPath = Path.Combine(_dataDir, "user_1.db");
            if (existing.Count > 0)
            {
                string latest = existing[existing.Count - 1];
                int latestIdx = ParseSuffixInt(Path.GetFileNameWithoutExtension(latest), "user_");
                long sz = 0;
                try { sz = new FileInfo(latest).Length; } catch { }
                if (sz >= _userDbMaxBytes)
                {
                    nextIdx = latestIdx + 1;
                    chosenPath = Path.Combine(_dataDir, "user_" + nextIdx + ".db");
                }
                else
                {
                    nextIdx = latestIdx;
                    chosenPath = latest;
                }
            }
            shardIndex = nextIdx;
            shardPath = chosenPath;
            IntPtr db = OpenOrCreateDbAt(chosenPath);
            EnsureSchemaOnDb(db);
            return db;
        }

        private long NextUserHymnId(IntPtr db, int shardIndex)
        {
            long minBase = 200000L + (long)(Math.Max(1, shardIndex) - 1) * 100000L;
            IntPtr st = Prepare(db, "SELECT COALESCE(MAX(id), ?) FROM hymns");
            try
            {
                SqliteNative.sqlite3_bind_int64(st, 1, minBase);
                if (SqliteNative.sqlite3_step(st) == SqliteNative.SQLITE_ROW)
                {
                    long cur = SqliteNative.sqlite3_column_int64(st, 0);
                    return (cur < minBase ? minBase : cur) + 1L;
                }
            }
            finally { SqliteNative.sqlite3_finalize(st); }
            return minBase + 1L;
        }

        private string FindOwnerDbPath(long hymnId, string uid)
        {
            List<string> candidates = new List<string>();
            if (hymnId >= 200000 || (!string.IsNullOrEmpty(uid) && uid.StartsWith("user:", StringComparison.OrdinalIgnoreCase)))
            {
                candidates.AddRange(ResolveUserDbPaths());
                candidates.Add(_dbPath);
                candidates.AddRange(ResolveCiasDbPaths());
            }
            else if (hymnId >= 100000 || (!string.IsNullOrEmpty(uid) && uid.StartsWith("cia-", StringComparison.OrdinalIgnoreCase)))
            {
                candidates.AddRange(ResolveCiasDbPaths());
                candidates.AddRange(ResolveUserDbPaths());
                candidates.Add(_dbPath);
            }
            else
            {
                candidates.Add(_dbPath);
                candidates.AddRange(ResolveUserDbPaths());
                candidates.AddRange(ResolveCiasDbPaths());
            }

            foreach (string cand in candidates)
            {
                if (string.IsNullOrEmpty(cand) || !File.Exists(cand)) continue;
                IntPtr db = OpenReadOnlyDb(cand);
                if (db == IntPtr.Zero) continue;
                List<IntPtr> allocs = new List<IntPtr>();
                try
                {
                    string sql = hymnId > 0 ? "SELECT 1 FROM hymns WHERE id = ? LIMIT 1" : "SELECT 1 FROM hymns WHERE uid = ? LIMIT 1";
                    IntPtr st = Prepare(db, sql);
                    try
                    {
                        if (hymnId > 0) SqliteNative.sqlite3_bind_int64(st, 1, hymnId);
                        else BindUtf8(st, 1, uid ?? "", allocs);
                        if (SqliteNative.sqlite3_step(st) == SqliteNative.SQLITE_ROW) return cand;
                    }
                    finally { SqliteNative.sqlite3_finalize(st); }
                }
                catch { }
                finally
                {
                    foreach (IntPtr p in allocs) Marshal.FreeHGlobal(p);
                    SqliteNative.sqlite3_close_v2(db);
                }
            }
            return null;
        }

        private IntPtr OpenReadOnlyDb(string path)
        {
            IntPtr pPath = SqliteNative.AllocUtf8(path);
            IntPtr db;
            try
            {
                int rc = SqliteNative.sqlite3_open_v2(pPath, out db, SqliteNative.SQLITE_OPEN_READONLY, IntPtr.Zero);
                if (rc != SqliteNative.SQLITE_OK)
                {
                    if (db != IntPtr.Zero) SqliteNative.sqlite3_close_v2(db);
                    return IntPtr.Zero;
                }
                SqliteNative.sqlite3_busy_timeout(db, 3000);
                try { ExecSql(db, "PRAGMA cache_size = -4000; PRAGMA temp_store = MEMORY;"); } catch { }
                return db;
            }
            finally
            {
                Marshal.FreeHGlobal(pPath);
            }
        }

        private IntPtr OpenWritableDb(string path)
        {
            IntPtr pPath = SqliteNative.AllocUtf8(path);
            IntPtr db;
            try
            {
                int rc = SqliteNative.sqlite3_open_v2(pPath, out db, SqliteNative.SQLITE_OPEN_READWRITE, IntPtr.Zero);
                if (rc != SqliteNative.SQLITE_OK)
                {
                    if (db != IntPtr.Zero) SqliteNative.sqlite3_close_v2(db);
                    return IntPtr.Zero;
                }
                SqliteNative.sqlite3_busy_timeout(db, 5000);
                try { ExecSql(db, "PRAGMA cache_size = -4000; PRAGMA temp_store = MEMORY;"); } catch { }
                return db;
            }
            finally
            {
                Marshal.FreeHGlobal(pPath);
            }
        }

        private IntPtr OpenDb()
        {
            string dir = Path.GetDirectoryName(_dbPath);
            if (!string.IsNullOrEmpty(dir) && !Directory.Exists(dir)) Directory.CreateDirectory(dir);
            IntPtr pPath = SqliteNative.AllocUtf8(_dbPath);
            IntPtr db;
            try
            {
                int rc = SqliteNative.sqlite3_open_v2(pPath, out db, SqliteNative.SQLITE_OPEN_READWRITE | SqliteNative.SQLITE_OPEN_CREATE, IntPtr.Zero);
                if (rc != SqliteNative.SQLITE_OK)
                {
                    string err = db != IntPtr.Zero ? SqliteNative.ReadUtf8Ptr(SqliteNative.sqlite3_errmsg(db)) : ("code " + rc);
                    if (db != IntPtr.Zero) SqliteNative.sqlite3_close_v2(db);
                    throw new Exception("Falha ao abrir SQLite (" + _dbPath + "): " + err);
                }
                SqliteNative.sqlite3_busy_timeout(db, 5000);
                // Limita cache em RAM do SQLite para evitar crescimento desnecessário (~8 MB por conexão)
                try { ExecSql(db, "PRAGMA cache_size = -8000; PRAGMA temp_store = MEMORY;"); } catch { }
                return db;
            }
            finally
            {
                Marshal.FreeHGlobal(pPath);
            }
        }

        private static void ExecSql(IntPtr db, string sql)
        {
            IntPtr pSql = SqliteNative.AllocUtf8(sql);
            IntPtr errPtr;
            try
            {
                int rc = SqliteNative.sqlite3_exec(db, pSql, IntPtr.Zero, IntPtr.Zero, out errPtr);
                if (rc != SqliteNative.SQLITE_OK)
                {
                    string msg = errPtr != IntPtr.Zero ? SqliteNative.ReadUtf8Ptr(errPtr) : ("rc=" + rc);
                    if (errPtr != IntPtr.Zero) SqliteNative.sqlite3_free(errPtr);
                    throw new Exception("SQLite error: " + msg);
                }
            }
            finally
            {
                Marshal.FreeHGlobal(pSql);
            }
        }

        private static IntPtr Prepare(IntPtr db, string sql)
        {
            IntPtr pSql = SqliteNative.AllocUtf8(sql);
            IntPtr stmt;
            IntPtr tail;
            try
            {
                int rc = SqliteNative.sqlite3_prepare_v2(db, pSql, -1, out stmt, out tail);
                if (rc != SqliteNative.SQLITE_OK)
                {
                    string msg = SqliteNative.ReadUtf8Ptr(SqliteNative.sqlite3_errmsg(db));
                    throw new Exception("SQLite prepare error: " + msg + " | SQL: " + sql);
                }
                return stmt;
            }
            finally
            {
                Marshal.FreeHGlobal(pSql);
            }
        }

        private static void BindUtf8(IntPtr stmt, int idx, string val, List<IntPtr> allocs)
        {
            int len;
            IntPtr p = SqliteNative.AllocUtf8WithLen(val ?? "", out len);
            allocs.Add(p);
            SqliteNative.sqlite3_bind_text(stmt, idx, p, len, IntPtr.Zero);
        }

        private static string NormalizeSearchText(string text)
        {
            if (string.IsNullOrEmpty(text)) return "";
            string formD = text.ToLowerInvariant().Normalize(NormalizationForm.FormD);
            StringBuilder sb = new StringBuilder(formD.Length);
            for (int i = 0; i < formD.Length; i++)
            {
                char ch = formD[i];
                if (System.Globalization.CharUnicodeInfo.GetUnicodeCategory(ch) != System.Globalization.UnicodeCategory.NonSpacingMark)
                    sb.Append(ch == 'ç' ? 'c' : ch);
            }
            string clean = Regex.Replace(sb.ToString(), @"[.,/#!$%\^&\*;:{}=\-_`~()\[\]""'?¿!¡]", " ");
            return Regex.Replace(clean, @"\s+", " ").Trim();
        }

        public void EnsureSchema()
        {
            lock (_dbSync)
            {
                IntPtr db = OpenDb();
                try
                {
                    ExecSql(db,
                        "PRAGMA foreign_keys = ON;" +
                        "CREATE TABLE IF NOT EXISTS app_meta (key TEXT PRIMARY KEY, value TEXT NOT NULL);" +
                        "CREATE TABLE IF NOT EXISTS collections (" +
                        "id INTEGER PRIMARY KEY AUTOINCREMENT, slug TEXT UNIQUE NOT NULL, name TEXT NOT NULL, edition TEXT, " +
                        "is_primary INTEGER NOT NULL DEFAULT 0, sort_order INTEGER NOT NULL DEFAULT 0, updated_at TEXT NOT NULL);" +
                        "CREATE TABLE IF NOT EXISTS hymns (" +
                        "id INTEGER PRIMARY KEY AUTOINCREMENT, collection_id INTEGER NOT NULL, uid TEXT UNIQUE NOT NULL, number TEXT, " +
                        "title TEXT NOT NULL, norm_title TEXT NOT NULL, slide_count INTEGER NOT NULL DEFAULT 0, " +
                        "has_chorus INTEGER NOT NULL DEFAULT 0, has_final INTEGER NOT NULL DEFAULT 0, has_repeats INTEGER NOT NULL DEFAULT 0, " +
                        "is_custom_edited INTEGER NOT NULL DEFAULT 0, source TEXT NOT NULL DEFAULT 'system', sort_order INTEGER NOT NULL DEFAULT 0, " +
                        "updated_at TEXT NOT NULL, FOREIGN KEY (collection_id) REFERENCES collections(id) ON DELETE CASCADE);" +
                        "CREATE TABLE IF NOT EXISTS hymn_slides (" +
                        "id INTEGER PRIMARY KEY AUTOINCREMENT, hymn_id INTEGER NOT NULL, slide_index INTEGER NOT NULL, " +
                        "slide_role TEXT NOT NULL DEFAULT 'verse', slide_label TEXT, raw_text TEXT NOT NULL, " +
                        "rendered_html TEXT NOT NULL, annotations_json TEXT NOT NULL DEFAULT '[]', updated_at TEXT NOT NULL, " +
                        "FOREIGN KEY (hymn_id) REFERENCES hymns(id) ON DELETE CASCADE);" +
                        "CREATE TABLE IF NOT EXISTS collection_assets (" +
                        "id INTEGER PRIMARY KEY AUTOINCREMENT, collection_id INTEGER NOT NULL, asset_type TEXT NOT NULL, " +
                        "name TEXT NOT NULL, payload_json TEXT NOT NULL, sort_order INTEGER NOT NULL DEFAULT 0, updated_at TEXT NOT NULL, " +
                        "FOREIGN KEY (collection_id) REFERENCES collections(id) ON DELETE CASCADE);" +
                        "CREATE INDEX IF NOT EXISTS idx_hymns_collection_order ON hymns(collection_id, sort_order);" +
                        "CREATE INDEX IF NOT EXISTS idx_hymns_norm_title ON hymns(norm_title);" +
                        "CREATE INDEX IF NOT EXISTS idx_hymns_number ON hymns(number);" +
                        "CREATE INDEX IF NOT EXISTS idx_slides_hymn_order ON hymn_slides(hymn_id, slide_index);"
                    );

                    // Limpeza única v3.0: remove coletâneas legadas mantendo somente Coletânea 2027 e pastas criadas pelo usuário
                    bool cleanedV3 = false;
                    IntPtr stChk = Prepare(db, "SELECT value FROM app_meta WHERE key = 'cleaned_legacy_v3' LIMIT 1");
                    try
                    {
                        if (SqliteNative.sqlite3_step(stChk) == SqliteNative.SQLITE_ROW)
                            cleanedV3 = (SqliteNative.ReadUtf8Column(stChk, 0) == "1");
                    }
                    finally { SqliteNative.sqlite3_finalize(stChk); }

                    if (!cleanedV3)
                    {
                        ExecSql(db,
                            "DELETE FROM collections WHERE slug IN ('coletanea-2018', 'cia-2018', 'avulsos-2018', 'coletanea-antiga') AND is_primary = 0;" +
                            "INSERT OR REPLACE INTO app_meta (key, value) VALUES ('cleaned_legacy_v3', '1');" +
                            "INSERT OR REPLACE INTO app_meta (key, value) VALUES ('schema_version', '2');"
                        );
                        try { ExecSql(db, "VACUUM;"); } catch { }
                    }
                }
                finally
                {
                    SqliteNative.sqlite3_close_v2(db);
                }
            }
        }

        private static JavaScriptSerializer CreateSerializer()
        {
            JavaScriptSerializer js = new JavaScriptSerializer();
            js.MaxJsonLength = 32 * 1024 * 1024;
            return js;
        }

        public Dictionary<string, object> GetCatalog(bool includeSlides)
        {
            if (!File.Exists(_dbPath)) EnsureSchema();
            IntPtr db = OpenReadOnlyDb(_dbPath);
            if (db == IntPtr.Zero) db = OpenDb();
            JavaScriptSerializer js = CreateSerializer();
            try
            {
                    Dictionary<string, string> meta = new Dictionary<string, string>();
                    IntPtr stMeta = Prepare(db, "SELECT key, value FROM app_meta");
                    try
                    {
                        while (SqliteNative.sqlite3_step(stMeta) == SqliteNative.SQLITE_ROW)
                            meta[SqliteNative.ReadUtf8Column(stMeta, 0)] = SqliteNative.ReadUtf8Column(stMeta, 1);
                    }
                    finally { SqliteNative.sqlite3_finalize(stMeta); }

                    List<Dictionary<string, object>> collections = new List<Dictionary<string, object>>();
                    Dictionary<long, Dictionary<string, object>> colMap = new Dictionary<long, Dictionary<string, object>>();

                    IntPtr stCol = Prepare(db, "SELECT id, slug, name, edition, is_primary, sort_order FROM collections ORDER BY is_primary DESC, sort_order ASC, id ASC");
                    try
                    {
                        while (SqliteNative.sqlite3_step(stCol) == SqliteNative.SQLITE_ROW)
                        {
                            long cid = SqliteNative.sqlite3_column_int64(stCol, 0);
                            Dictionary<string, object> cObj = new Dictionary<string, object>
                            {
                                { "id", cid },
                                { "slug", SqliteNative.ReadUtf8Column(stCol, 1) },
                                { "name", SqliteNative.ReadUtf8Column(stCol, 2) },
                                { "edition", SqliteNative.ReadUtf8Column(stCol, 3) },
                                { "isPrimary", SqliteNative.sqlite3_column_int(stCol, 4) != 0 },
                                { "sortOrder", SqliteNative.sqlite3_column_int(stCol, 5) },
                                { "songs", new List<Dictionary<string, object>>() },
                                { "media", new List<object>() },
                                { "warnings", new List<object>() }
                            };
                            collections.Add(cObj);
                            colMap[cid] = cObj;
                        }
                    }
                    finally { SqliteNative.sqlite3_finalize(stCol); }

                    Dictionary<long, Dictionary<string, object>> hymnMap = new Dictionary<long, Dictionary<string, object>>();
                    IntPtr stHymn = Prepare(db, "SELECT id, collection_id, uid, number, title, slide_count, has_chorus, has_final, has_repeats, is_custom_edited, source FROM hymns ORDER BY collection_id ASC, sort_order ASC, id ASC");
                    try
                    {
                        while (SqliteNative.sqlite3_step(stHymn) == SqliteNative.SQLITE_ROW)
                        {
                            long hid = SqliteNative.sqlite3_column_int64(stHymn, 0);
                            long cid = SqliteNative.sqlite3_column_int64(stHymn, 1);
                            Dictionary<string, object> colObj;
                            if (!colMap.TryGetValue(cid, out colObj)) continue;

                            Dictionary<string, object> hObj = new Dictionary<string, object>
                            {
                                { "id", hid },
                                { "collectionId", cid },
                                { "uid", SqliteNative.ReadUtf8Column(stHymn, 2) },
                                { "number", SqliteNative.ReadUtf8Column(stHymn, 3) },
                                { "title", SqliteNative.ReadUtf8Column(stHymn, 4) },
                                { "slideCount", SqliteNative.sqlite3_column_int(stHymn, 5) },
                                { "hasChorus", SqliteNative.sqlite3_column_int(stHymn, 6) != 0 },
                                { "hasFinal", SqliteNative.sqlite3_column_int(stHymn, 7) != 0 },
                                { "hasRepeats", SqliteNative.sqlite3_column_int(stHymn, 8) != 0 },
                                { "isCustomEdited", SqliteNative.sqlite3_column_int(stHymn, 9) != 0 },
                                { "source", SqliteNative.ReadUtf8Column(stHymn, 10) }
                            };
                            if (includeSlides)
                            {
                                hObj["slides"] = new List<Dictionary<string, object>>();
                                hymnMap[hid] = hObj;
                            }
                            ((List<Dictionary<string, object>>)colObj["songs"]).Add(hObj);
                        }
                    }
                    finally { SqliteNative.sqlite3_finalize(stHymn); }

                    if (includeSlides)
                    {
                        IntPtr stSl = Prepare(db, "SELECT hymn_id, slide_index, slide_role, slide_label, raw_text, rendered_html, annotations_json FROM hymn_slides ORDER BY hymn_id ASC, slide_index ASC");
                        try
                        {
                            while (SqliteNative.sqlite3_step(stSl) == SqliteNative.SQLITE_ROW)
                            {
                                long hid = SqliteNative.sqlite3_column_int64(stSl, 0);
                                Dictionary<string, object> hObj;
                                if (!hymnMap.TryGetValue(hid, out hObj)) continue;
                                string annsRaw = SqliteNative.ReadUtf8Column(stSl, 6);
                                object annsParsed;
                                try { annsParsed = js.Deserialize<object>(string.IsNullOrEmpty(annsRaw) ? "[]" : annsRaw); }
                                catch { annsParsed = new object[0]; }
                                ((List<Dictionary<string, object>>)hObj["slides"]).Add(new Dictionary<string, object>
                                {
                                    { "slideIndex", SqliteNative.sqlite3_column_int(stSl, 1) },
                                    { "role", SqliteNative.ReadUtf8Column(stSl, 2) },
                                    { "label", SqliteNative.ReadUtf8Column(stSl, 3) },
                                    { "rawText", SqliteNative.ReadUtf8Column(stSl, 4) },
                                    { "renderedHtml", SqliteNative.ReadUtf8Column(stSl, 5) },
                                    { "annotations", annsParsed }
                                });
                            }
                        }
                        finally { SqliteNative.sqlite3_finalize(stSl); }
                    }

                    IntPtr stAst = Prepare(db, "SELECT collection_id, asset_type, payload_json FROM collection_assets ORDER BY sort_order ASC, id ASC");
                    try
                    {
                        while (SqliteNative.sqlite3_step(stAst) == SqliteNative.SQLITE_ROW)
                        {
                            long cid = SqliteNative.sqlite3_column_int64(stAst, 0);
                            Dictionary<string, object> colObj;
                            if (!colMap.TryGetValue(cid, out colObj)) continue;
                            string aType = SqliteNative.ReadUtf8Column(stAst, 1);
                            string payloadRaw = SqliteNative.ReadUtf8Column(stAst, 2);
                            try
                            {
                                object parsed = js.Deserialize<object>(payloadRaw);
                                if (aType == "warning") ((List<object>)colObj["warnings"]).Add(parsed);
                                else ((List<object>)colObj["media"]).Add(parsed);
                            }
                            catch { }
                        }
                    }
                    finally { SqliteNative.sqlite3_finalize(stAst); }

                    List<string> extraDbs = new List<string>();
                    extraDbs.AddRange(ResolveCiasDbPaths());
                    extraDbs.AddRange(ResolveUserDbPaths());
                    foreach (string extraPath in extraDbs)
                    {
                        IntPtr extraDb = OpenReadOnlyDb(extraPath);
                        if (extraDb != IntPtr.Zero)
                        {
                            try
                            {
                                AppendCatalogFromDb(extraDb, js, collections, colMap, includeSlides);
                            }
                            catch { }
                            finally
                            {
                                SqliteNative.sqlite3_close_v2(extraDb);
                            }
                        }
                    }

                    return new Dictionary<string, object>
                    {
                        { "ok", true },
                        { "schemaVersion", 1 },
                        { "edition", meta.ContainsKey("edition") ? meta["edition"] : "2027" },
                        { "meta", meta },
                        { "collections", collections }
                    };
                }
                finally
                {
                    SqliteNative.sqlite3_close_v2(db);
                }
        }

        private static void AppendCatalogFromDb(IntPtr db, JavaScriptSerializer js, List<Dictionary<string, object>> collections, Dictionary<long, Dictionary<string, object>> colMap, bool includeSlides)
        {
            Dictionary<long, Dictionary<string, object>> hymnMap = new Dictionary<long, Dictionary<string, object>>();
            IntPtr stCol = Prepare(db, "SELECT id, slug, name, edition, is_primary, sort_order FROM collections ORDER BY sort_order ASC, id ASC");
            try
            {
                while (SqliteNative.sqlite3_step(stCol) == SqliteNative.SQLITE_ROW)
                {
                    long cid = SqliteNative.sqlite3_column_int64(stCol, 0);
                    if (colMap.ContainsKey(cid)) continue;
                    Dictionary<string, object> cObj = new Dictionary<string, object>
                    {
                        { "id", cid },
                        { "slug", SqliteNative.ReadUtf8Column(stCol, 1) },
                        { "name", SqliteNative.ReadUtf8Column(stCol, 2) },
                        { "edition", SqliteNative.ReadUtf8Column(stCol, 3) },
                        { "isPrimary", SqliteNative.sqlite3_column_int(stCol, 4) != 0 },
                        { "sortOrder", SqliteNative.sqlite3_column_int(stCol, 5) },
                        { "songs", new List<Dictionary<string, object>>() },
                        { "media", new List<object>() },
                        { "warnings", new List<object>() }
                    };
                    collections.Add(cObj);
                    colMap[cid] = cObj;
                }
            }
            finally { SqliteNative.sqlite3_finalize(stCol); }

            IntPtr stHymn = Prepare(db, "SELECT id, collection_id, uid, number, title, slide_count, has_chorus, has_final, has_repeats, is_custom_edited, source FROM hymns ORDER BY collection_id ASC, sort_order ASC, id ASC");
            try
            {
                while (SqliteNative.sqlite3_step(stHymn) == SqliteNative.SQLITE_ROW)
                {
                    long hid = SqliteNative.sqlite3_column_int64(stHymn, 0);
                    long cid = SqliteNative.sqlite3_column_int64(stHymn, 1);
                    Dictionary<string, object> colObj;
                    if (!colMap.TryGetValue(cid, out colObj)) continue;
                    Dictionary<string, object> hObj = new Dictionary<string, object>
                    {
                        { "id", hid },
                        { "collectionId", cid },
                        { "uid", SqliteNative.ReadUtf8Column(stHymn, 2) },
                        { "number", SqliteNative.ReadUtf8Column(stHymn, 3) },
                        { "title", SqliteNative.ReadUtf8Column(stHymn, 4) },
                        { "slideCount", SqliteNative.sqlite3_column_int(stHymn, 5) },
                        { "hasChorus", SqliteNative.sqlite3_column_int(stHymn, 6) != 0 },
                        { "hasFinal", SqliteNative.sqlite3_column_int(stHymn, 7) != 0 },
                        { "hasRepeats", SqliteNative.sqlite3_column_int(stHymn, 8) != 0 },
                        { "isCustomEdited", SqliteNative.sqlite3_column_int(stHymn, 9) != 0 },
                        { "source", SqliteNative.ReadUtf8Column(stHymn, 10) }
                    };
                    if (includeSlides)
                    {
                        hObj["slides"] = new List<Dictionary<string, object>>();
                        hymnMap[hid] = hObj;
                    }
                    ((List<Dictionary<string, object>>)colObj["songs"]).Add(hObj);
                }
            }
            finally { SqliteNative.sqlite3_finalize(stHymn); }

            if (includeSlides)
            {
                IntPtr stSl = Prepare(db, "SELECT hymn_id, slide_index, slide_role, slide_label, raw_text, rendered_html, annotations_json FROM hymn_slides ORDER BY hymn_id ASC, slide_index ASC");
                try
                {
                    while (SqliteNative.sqlite3_step(stSl) == SqliteNative.SQLITE_ROW)
                    {
                        long hid = SqliteNative.sqlite3_column_int64(stSl, 0);
                        Dictionary<string, object> hObj;
                        if (!hymnMap.TryGetValue(hid, out hObj)) continue;
                        string annsRaw = SqliteNative.ReadUtf8Column(stSl, 6);
                        object annsParsed;
                        try { annsParsed = js.Deserialize<object>(string.IsNullOrEmpty(annsRaw) ? "[]" : annsRaw); }
                        catch { annsParsed = new object[0]; }
                        ((List<Dictionary<string, object>>)hObj["slides"]).Add(new Dictionary<string, object>
                        {
                            { "slideIndex", SqliteNative.sqlite3_column_int(stSl, 1) },
                            { "role", SqliteNative.ReadUtf8Column(stSl, 2) },
                            { "label", SqliteNative.ReadUtf8Column(stSl, 3) },
                            { "rawText", SqliteNative.ReadUtf8Column(stSl, 4) },
                            { "renderedHtml", SqliteNative.ReadUtf8Column(stSl, 5) },
                            { "annotations", annsParsed }
                        });
                    }
                }
                finally { SqliteNative.sqlite3_finalize(stSl); }
            }
        }

        private static Dictionary<string, object> ReadHymnFromDb(IntPtr db, long hymnId, string uid, JavaScriptSerializer js)
        {
            List<IntPtr> allocs = new List<IntPtr>();
            try
            {
                string sql = hymnId > 0
                    ? "SELECT id, collection_id, uid, number, title, slide_count, has_chorus, has_final, has_repeats, is_custom_edited, source FROM hymns WHERE id = ? LIMIT 1"
                    : "SELECT id, collection_id, uid, number, title, slide_count, has_chorus, has_final, has_repeats, is_custom_edited, source FROM hymns WHERE uid = ? LIMIT 1";
                IntPtr st = Prepare(db, sql);
                Dictionary<string, object> hObj = null;
                long resolvedId = 0;
                try
                {
                    if (hymnId > 0) SqliteNative.sqlite3_bind_int64(st, 1, hymnId);
                    else BindUtf8(st, 1, uid ?? "", allocs);

                    if (SqliteNative.sqlite3_step(st) == SqliteNative.SQLITE_ROW)
                    {
                        resolvedId = SqliteNative.sqlite3_column_int64(st, 0);
                        hObj = new Dictionary<string, object>
                        {
                            { "id", resolvedId },
                            { "collectionId", SqliteNative.sqlite3_column_int64(st, 1) },
                            { "uid", SqliteNative.ReadUtf8Column(st, 2) },
                            { "number", SqliteNative.ReadUtf8Column(st, 3) },
                            { "title", SqliteNative.ReadUtf8Column(st, 4) },
                            { "slideCount", SqliteNative.sqlite3_column_int(st, 5) },
                            { "hasChorus", SqliteNative.sqlite3_column_int(st, 6) != 0 },
                            { "hasFinal", SqliteNative.sqlite3_column_int(st, 7) != 0 },
                            { "hasRepeats", SqliteNative.sqlite3_column_int(st, 8) != 0 },
                            { "isCustomEdited", SqliteNative.sqlite3_column_int(st, 9) != 0 },
                            { "source", SqliteNative.ReadUtf8Column(st, 10) }
                        };
                    }
                }
                finally { SqliteNative.sqlite3_finalize(st); }

                if (hObj == null) return null;

                List<Dictionary<string, object>> slides = new List<Dictionary<string, object>>();
                IntPtr stSl = Prepare(db, "SELECT id, slide_index, slide_role, slide_label, raw_text, rendered_html, annotations_json FROM hymn_slides WHERE hymn_id = ? ORDER BY slide_index ASC");
                try
                {
                    SqliteNative.sqlite3_bind_int64(stSl, 1, resolvedId);
                    while (SqliteNative.sqlite3_step(stSl) == SqliteNative.SQLITE_ROW)
                    {
                        string annsRaw = SqliteNative.ReadUtf8Column(stSl, 6);
                        object annsParsed;
                        try { annsParsed = js.Deserialize<object>(string.IsNullOrEmpty(annsRaw) ? "[]" : annsRaw); }
                        catch { annsParsed = new object[0]; }
                        slides.Add(new Dictionary<string, object>
                        {
                            { "id", SqliteNative.sqlite3_column_int64(stSl, 0) },
                            { "slideIndex", SqliteNative.sqlite3_column_int(stSl, 1) },
                            { "role", SqliteNative.ReadUtf8Column(stSl, 2) },
                            { "label", SqliteNative.ReadUtf8Column(stSl, 3) },
                            { "rawText", SqliteNative.ReadUtf8Column(stSl, 4) },
                            { "renderedHtml", SqliteNative.ReadUtf8Column(stSl, 5) },
                            { "annotations", annsParsed }
                        });
                    }
                }
                finally { SqliteNative.sqlite3_finalize(stSl); }

                hObj["slides"] = slides;
                return hObj;
            }
            finally
            {
                foreach (IntPtr p in allocs) Marshal.FreeHGlobal(p);
            }
        }

        public void SaveMediaAssetsForHymn(long hymnId, Dictionary<string, PptxMediaAsset> assets)
        {
            if (assets == null || assets.Count == 0) return;
            lock (_dbSync)
            {
                string owner = hymnId > 0 ? FindOwnerDbPath(hymnId, null) : _dbPath;
                if (string.IsNullOrEmpty(owner)) owner = _dbPath;
                IntPtr db = OpenOrCreateDbAt(owner);
                EnsureSchemaOnDb(db);
                List<IntPtr> allocs = new List<IntPtr>();
                try
                {
                    ExecSql(db, "BEGIN IMMEDIATE;");
                    foreach (KeyValuePair<string, PptxMediaAsset> kv in assets)
                    {
                        if (kv.Value == null || kv.Value.Data == null || kv.Value.Data.Length == 0) continue;
                        IntPtr st = Prepare(db, "INSERT OR REPLACE INTO media_assets (hash, mime_type, ext, data) VALUES (?, ?, ?, ?)");
                        IntPtr blobPtr = IntPtr.Zero;
                        try
                        {
                            BindUtf8(st, 1, kv.Key, allocs);
                            BindUtf8(st, 2, kv.Value.MimeType ?? "application/octet-stream", allocs);
                            BindUtf8(st, 3, kv.Value.Ext ?? ".png", allocs);
                            blobPtr = Marshal.AllocHGlobal(kv.Value.Data.Length);
                            Marshal.Copy(kv.Value.Data, 0, blobPtr, kv.Value.Data.Length);
                            SqliteNative.sqlite3_bind_blob(st, 4, blobPtr, kv.Value.Data.Length, IntPtr.Zero);
                            SqliteNative.sqlite3_step(st);
                        }
                        finally
                        {
                            SqliteNative.sqlite3_finalize(st);
                            if (blobPtr != IntPtr.Zero) Marshal.FreeHGlobal(blobPtr);
                        }
                    }
                    ExecSql(db, "COMMIT;");
                }
                catch
                {
                    try { ExecSql(db, "ROLLBACK;"); } catch { }
                }
                finally
                {
                    foreach (IntPtr p in allocs) Marshal.FreeHGlobal(p);
                    SqliteNative.sqlite3_close_v2(db);
                }
            }
        }

        public bool TryGetMediaAsset(string hash, out string mimeType, out byte[] data)
        {
            mimeType = "application/octet-stream";
            data = null;
            if (string.IsNullOrEmpty(hash) || !Regex.IsMatch(hash, "^[a-fA-F0-9]{16,64}$"))
                return false;
            string cleanHash = hash.ToLowerInvariant();
            List<string> paths = new List<string>();
            paths.AddRange(ResolveCiasDbPaths());
            paths.AddRange(ResolveUserDbPaths());
            paths.Add(_dbPath);
            if (paths.Count == 0) return false;

            foreach (string ciasPath in paths)
            {
                IntPtr db = OpenReadOnlyDb(ciasPath);
                if (db == IntPtr.Zero) continue;
                List<IntPtr> allocs = new List<IntPtr>();
                try
                {
                    IntPtr st = Prepare(db, "SELECT mime_type, data FROM media_assets WHERE hash = ? LIMIT 1");
                    try
                    {
                        BindUtf8(st, 1, cleanHash, allocs);
                        if (SqliteNative.sqlite3_step(st) == SqliteNative.SQLITE_ROW)
                        {
                            string mt = SqliteNative.ReadUtf8Column(st, 0);
                            if (!string.IsNullOrEmpty(mt)) mimeType = mt;
                            data = SqliteNative.ReadBlobColumn(st, 1);
                            if (data != null && data.Length > 0) return true;
                        }
                    }
                    finally { SqliteNative.sqlite3_finalize(st); }
                }
                catch { }
                finally
                {
                    foreach (IntPtr p in allocs) Marshal.FreeHGlobal(p);
                    SqliteNative.sqlite3_close_v2(db);
                }
            }
            return false;
        }

        public Dictionary<string, object> GetHymn(long hymnId, string uid)
        {
            JavaScriptSerializer js = CreateSerializer();
            string owner = FindOwnerDbPath(hymnId, uid);
            if (string.IsNullOrEmpty(owner)) return null;
            IntPtr db = OpenReadOnlyDb(owner);
            if (db == IntPtr.Zero) return null;
            try
            {
                return ReadHymnFromDb(db, hymnId, uid, js);
            }
            catch { return null; }
            finally
            {
                SqliteNative.sqlite3_close_v2(db);
            }
        }

        public Dictionary<string, object> SaveHymn(Dictionary<string, object> payload)
        {
            long reqId = payload.ContainsKey("id") && payload["id"] != null ? Convert.ToInt64(payload["id"]) : 0;
            long colId = payload.ContainsKey("collectionId") && payload["collectionId"] != null ? Convert.ToInt64(payload["collectionId"]) : 0;
            string title = payload.ContainsKey("title") ? Convert.ToString(payload["title"]).Trim() : "";
            if (string.IsNullOrEmpty(title)) throw new ArgumentException("Título inválido.");

            string number = payload.ContainsKey("number") && payload["number"] != null ? Convert.ToString(payload["number"]).Trim() : "";
            if (string.IsNullOrEmpty(number))
            {
                Match nm = Regex.Match(title, @"^0*(\d{1,4})\s*[–—\-]\s*");
                if (nm.Success) number = nm.Groups[1].Value;
            }
            string uid = payload.ContainsKey("uid") && payload["uid"] != null ? Convert.ToString(payload["uid"]).Trim() : "";
            string source = payload.ContainsKey("source") && payload["source"] != null ? Convert.ToString(payload["source"]) : "user";
            bool markCustom = !(payload.ContainsKey("markCustom") && payload["markCustom"] is bool && !((bool)payload["markCustom"]));

            object[] rawSlides = new object[0];
            if (payload.ContainsKey("slides") && payload["slides"] is System.Collections.ArrayList)
                rawSlides = ((System.Collections.ArrayList)payload["slides"]).ToArray();
            else if (payload.ContainsKey("slides") && payload["slides"] is object[])
                rawSlides = (object[])payload["slides"];

            int hasChorus = 0, hasFinal = 0, hasRepeats = 0;
            JavaScriptSerializer js = CreateSerializer();
            List<Dictionary<string, object>> slidesNorm = new List<Dictionary<string, object>>();
            for (int i = 0; i < rawSlides.Length; i++)
            {
                Dictionary<string, object> sd = rawSlides[i] as Dictionary<string, object>;
                if (sd == null) continue;
                string role = sd.ContainsKey("role") && sd["role"] != null ? Convert.ToString(sd["role"]) : "verse";
                string label = sd.ContainsKey("label") && sd["label"] != null ? Convert.ToString(sd["label"]) : "";
                string rawText = sd.ContainsKey("rawText") && sd["rawText"] != null ? Convert.ToString(sd["rawText"]) : "";
                string renderedHtml = sd.ContainsKey("renderedHtml") && sd["renderedHtml"] != null ? Convert.ToString(sd["renderedHtml"]) : "";
                string annsJson = "[]";
                bool hasAnn = false;
                if (sd.ContainsKey("annotations") && sd["annotations"] != null)
                {
                    annsJson = js.Serialize(sd["annotations"]);
                    hasAnn = annsJson != "[]" && annsJson != "null";
                }
                if (role == "chorus") hasChorus = 1;
                if (role == "final") hasFinal = 1;
                if (hasAnn) hasRepeats = 1;
                slidesNorm.Add(new Dictionary<string, object>
                {
                    { "role", role }, { "label", label }, { "rawText", rawText }, { "renderedHtml", renderedHtml }, { "annotationsJson", annsJson }
                });
            }

            string now = DateTime.UtcNow.ToString("o");
            string normTitle = NormalizeSearchText(title);
            long savedId = 0;

            lock (_dbSync)
            {
                IntPtr db = IntPtr.Zero;
                int userShardIdx = 1;
                string userShardPath = null;
                bool isNewInsert = (reqId <= 0);
                if (!isNewInsert)
                {
                    string owner = FindOwnerDbPath(reqId, uid);
                    if (!string.IsNullOrEmpty(owner))
                    {
                        db = OpenOrCreateDbAt(owner);
                        EnsureSchemaOnDb(db);
                    }
                }
                if (db == IntPtr.Zero)
                {
                    isNewInsert = true;
                    db = OpenWritableUserShardDb(out userShardIdx, out userShardPath);
                }
                List<IntPtr> allocs = new List<IntPtr>();
                try
                {
                    ExecSql(db, "PRAGMA foreign_keys = ON; BEGIN IMMEDIATE;");
                    if (!isNewInsert && reqId > 0)
                    {
                        IntPtr stUp = Prepare(db, "UPDATE hymns SET number = ?, title = ?, norm_title = ?, slide_count = ?, has_chorus = ?, has_final = ?, has_repeats = ?, is_custom_edited = CASE WHEN ? = 1 THEN 1 ELSE is_custom_edited END, updated_at = ? WHERE id = ?");
                        try
                        {
                            BindUtf8(stUp, 1, number, allocs);
                            BindUtf8(stUp, 2, title, allocs);
                            BindUtf8(stUp, 3, normTitle, allocs);
                            SqliteNative.sqlite3_bind_int(stUp, 4, slidesNorm.Count);
                            SqliteNative.sqlite3_bind_int(stUp, 5, hasChorus);
                            SqliteNative.sqlite3_bind_int(stUp, 6, hasFinal);
                            SqliteNative.sqlite3_bind_int(stUp, 7, hasRepeats);
                            SqliteNative.sqlite3_bind_int(stUp, 8, markCustom ? 1 : 0);
                            BindUtf8(stUp, 9, now, allocs);
                            SqliteNative.sqlite3_bind_int64(stUp, 10, reqId);
                            int rc = SqliteNative.sqlite3_step(stUp);
                            if (rc != SqliteNative.SQLITE_DONE) throw new Exception("Erro ao atualizar hino.");
                        }
                        finally { SqliteNative.sqlite3_finalize(stUp); }
                        savedId = reqId;
                    }
                    else
                    {
                        if (colId <= 0) colId = 2001;
                        // Garante que a coleção alvo exista localmente dentro do shard de usuário
                        bool hasColInShard = false;
                        IntPtr stChkC = Prepare(db, "SELECT 1 FROM collections WHERE id = ? LIMIT 1");
                        try
                        {
                            SqliteNative.sqlite3_bind_int64(stChkC, 1, colId);
                            hasColInShard = (SqliteNative.sqlite3_step(stChkC) == SqliteNative.SQLITE_ROW);
                        }
                        finally { SqliteNative.sqlite3_finalize(stChkC); }

                        if (!hasColInShard)
                        {
                            string cSlug = (colId == 1 ? "coletanea-2027" : (colId == 1001 ? "coletanea-cias-animada" : "louvores-usuario-" + colId));
                            string cName = (colId == 1 ? "Coletânea Principal (2027)" : (colId == 1001 ? "Coletânea CIAs (Animada)" : "Louvores Adicionados"));
                            string cEd = (colId == 1 ? "2027" : (colId == 1001 ? "cias-2027" : "user"));
                            int cPri = (colId == 1 ? 1 : 0);
                            int cOrd = (colId == 1 ? 0 : (colId == 1001 ? 1 : 20));
                            IntPtr stInsC = Prepare(db, "INSERT OR IGNORE INTO collections (id, slug, name, edition, is_primary, sort_order, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)");
                            try
                            {
                                SqliteNative.sqlite3_bind_int64(stInsC, 1, colId);
                                BindUtf8(stInsC, 2, cSlug, allocs);
                                BindUtf8(stInsC, 3, cName, allocs);
                                BindUtf8(stInsC, 4, cEd, allocs);
                                SqliteNative.sqlite3_bind_int(stInsC, 5, cPri);
                                SqliteNative.sqlite3_bind_int(stInsC, 6, cOrd);
                                BindUtf8(stInsC, 7, now, allocs);
                                SqliteNative.sqlite3_step(stInsC);
                            }
                            finally { SqliteNative.sqlite3_finalize(stInsC); }
                        }

                        if (string.IsNullOrEmpty(uid))
                            uid = "user:" + Guid.NewGuid().ToString("N");

                        int nextOrder = 0;
                        IntPtr stOrd = Prepare(db, "SELECT COALESCE(MAX(sort_order) + 1, 0) FROM hymns WHERE collection_id = ?");
                        try
                        {
                            SqliteNative.sqlite3_bind_int64(stOrd, 1, colId);
                            if (SqliteNative.sqlite3_step(stOrd) == SqliteNative.SQLITE_ROW)
                                nextOrder = SqliteNative.sqlite3_column_int(stOrd, 0);
                        }
                        finally { SqliteNative.sqlite3_finalize(stOrd); }

                        long assignedId = NextUserHymnId(db, userShardIdx);
                        IntPtr stIn = Prepare(db, "INSERT INTO hymns (id, collection_id, uid, number, title, norm_title, slide_count, has_chorus, has_final, has_repeats, is_custom_edited, source, sort_order, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)");
                        try
                        {
                            SqliteNative.sqlite3_bind_int64(stIn, 1, assignedId);
                            SqliteNative.sqlite3_bind_int64(stIn, 2, colId);
                            BindUtf8(stIn, 3, uid, allocs);
                            BindUtf8(stIn, 4, number, allocs);
                            BindUtf8(stIn, 5, title, allocs);
                            BindUtf8(stIn, 6, normTitle, allocs);
                            SqliteNative.sqlite3_bind_int(stIn, 7, slidesNorm.Count);
                            SqliteNative.sqlite3_bind_int(stIn, 8, hasChorus);
                            SqliteNative.sqlite3_bind_int(stIn, 9, hasFinal);
                            SqliteNative.sqlite3_bind_int(stIn, 10, hasRepeats);
                            SqliteNative.sqlite3_bind_int(stIn, 11, markCustom ? 1 : 0);
                            BindUtf8(stIn, 12, source, allocs);
                            SqliteNative.sqlite3_bind_int(stIn, 13, nextOrder);
                            BindUtf8(stIn, 14, now, allocs);
                            int rc = SqliteNative.sqlite3_step(stIn);
                            if (rc != SqliteNative.SQLITE_DONE) throw new Exception("Erro ao inserir hino.");
                            savedId = assignedId;
                        }
                        finally { SqliteNative.sqlite3_finalize(stIn); }
                    }

                    IntPtr stDelSl = Prepare(db, "DELETE FROM hymn_slides WHERE hymn_id = ?");
                    try
                    {
                        SqliteNative.sqlite3_bind_int64(stDelSl, 1, savedId);
                        SqliteNative.sqlite3_step(stDelSl);
                    }
                    finally { SqliteNative.sqlite3_finalize(stDelSl); }

                    for (int idx = 0; idx < slidesNorm.Count; idx++)
                    {
                        Dictionary<string, object> sRow = slidesNorm[idx];
                        IntPtr stInSl = Prepare(db, "INSERT INTO hymn_slides (hymn_id, slide_index, slide_role, slide_label, raw_text, rendered_html, annotations_json, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)");
                        try
                        {
                            SqliteNative.sqlite3_bind_int64(stInSl, 1, savedId);
                            SqliteNative.sqlite3_bind_int(stInSl, 2, idx);
                            BindUtf8(stInSl, 3, (string)sRow["role"], allocs);
                            BindUtf8(stInSl, 4, (string)sRow["label"], allocs);
                            BindUtf8(stInSl, 5, (string)sRow["rawText"], allocs);
                            BindUtf8(stInSl, 6, (string)sRow["renderedHtml"], allocs);
                            BindUtf8(stInSl, 7, (string)sRow["annotationsJson"], allocs);
                            BindUtf8(stInSl, 8, now, allocs);
                            SqliteNative.sqlite3_step(stInSl);
                        }
                        finally { SqliteNative.sqlite3_finalize(stInSl); }
                    }

                    ExecSql(db, "COMMIT;");
                }
                catch
                {
                    try { ExecSql(db, "ROLLBACK;"); } catch { }
                    throw;
                }
                finally
                {
                    foreach (IntPtr p in allocs) Marshal.FreeHGlobal(p);
                    SqliteNative.sqlite3_close_v2(db);
                }
            }

            return GetHymn(savedId, null);
        }

        public Dictionary<string, object> ImportOfficialHymnsList(List<Dictionary<string, object>> hymnsList, string edition, bool preserveCustom)
        {
            string ed = string.IsNullOrEmpty(edition) ? "2027" : edition.Trim();
            string now = DateTime.UtcNow.ToString("o");
            JavaScriptSerializer js = CreateSerializer();
            int insertedCnt = 0;
            int updatedCnt = 0;
            int skippedCustom = 0;
            long targetColId = 0;

            lock (_dbSync)
            {
                IntPtr db = OpenDb();
                List<IntPtr> allocs = new List<IntPtr>();
                try
                {
                    ExecSql(db, "PRAGMA foreign_keys = ON; BEGIN IMMEDIATE;");
                    IntPtr stPri = Prepare(db, "SELECT id FROM collections WHERE is_primary = 1 ORDER BY sort_order ASC LIMIT 1");
                    try
                    {
                        if (SqliteNative.sqlite3_step(stPri) == SqliteNative.SQLITE_ROW)
                            targetColId = SqliteNative.sqlite3_column_int64(stPri, 0);
                    }
                    finally { SqliteNative.sqlite3_finalize(stPri); }

                    string colDisplay = "Coletânea Principal (" + ed + ")";
                    if (targetColId > 0)
                    {
                        IntPtr stUpCol = Prepare(db, "UPDATE collections SET name = ?, edition = ?, updated_at = ? WHERE id = ?");
                        try
                        {
                            BindUtf8(stUpCol, 1, colDisplay, allocs);
                            BindUtf8(stUpCol, 2, ed, allocs);
                            BindUtf8(stUpCol, 3, now, allocs);
                            SqliteNative.sqlite3_bind_int64(stUpCol, 4, targetColId);
                            SqliteNative.sqlite3_step(stUpCol);
                        }
                        finally { SqliteNative.sqlite3_finalize(stUpCol); }
                    }
                    else
                    {
                        IntPtr stInCol = Prepare(db, "INSERT INTO collections (slug, name, edition, is_primary, sort_order, updated_at) VALUES ('coletanea-2027', ?, ?, 1, 0, ?)");
                        try
                        {
                            BindUtf8(stInCol, 1, colDisplay, allocs);
                            BindUtf8(stInCol, 2, ed, allocs);
                            BindUtf8(stInCol, 3, now, allocs);
                            SqliteNative.sqlite3_step(stInCol);
                            targetColId = SqliteNative.sqlite3_last_insert_rowid(db);
                        }
                        finally { SqliteNative.sqlite3_finalize(stInCol); }
                    }

                    for (int hIdx = 0; hIdx < hymnsList.Count; hIdx++)
                    {
                        Dictionary<string, object> h = hymnsList[hIdx];
                        string uid = Convert.ToString(h["uid"]);
                        string num = h.ContainsKey("number") ? Convert.ToString(h["number"]) : "";
                        string title = Convert.ToString(h["title"]);
                        string normTitle = NormalizeSearchText(title);
                        List<Dictionary<string, object>> slides = (List<Dictionary<string, object>>)h["slides"];

                        int hasCh = 0, hasFin = 0, hasRep = 0;
                        foreach (Dictionary<string, object> sl in slides)
                        {
                            string r = Convert.ToString(sl["role"]);
                            if (r == "chorus") hasCh = 1;
                            if (r == "final") hasFin = 1;
                            object anns = sl["annotations"];
                            if (anns is System.Collections.ICollection && ((System.Collections.ICollection)anns).Count > 0) hasRep = 1;
                        }

                        long existingId = 0;
                        int existingCustom = 0;
                        IntPtr stChk = Prepare(db, "SELECT id, is_custom_edited FROM hymns WHERE uid = ? LIMIT 1");
                        try
                        {
                            BindUtf8(stChk, 1, uid, allocs);
                            if (SqliteNative.sqlite3_step(stChk) == SqliteNative.SQLITE_ROW)
                            {
                                existingId = SqliteNative.sqlite3_column_int64(stChk, 0);
                                existingCustom = SqliteNative.sqlite3_column_int(stChk, 1);
                            }
                        }
                        finally { SqliteNative.sqlite3_finalize(stChk); }

                        if (existingId > 0 && preserveCustom && existingCustom == 1)
                        {
                            skippedCustom++;
                            continue;
                        }

                        long hid;
                        if (existingId > 0)
                        {
                            IntPtr stUp = Prepare(db, "UPDATE hymns SET collection_id=?, number=?, title=?, norm_title=?, slide_count=?, has_chorus=?, has_final=?, has_repeats=?, is_custom_edited=0, source='pptx-update', sort_order=?, updated_at=? WHERE id=?");
                            try
                            {
                                SqliteNative.sqlite3_bind_int64(stUp, 1, targetColId);
                                BindUtf8(stUp, 2, num, allocs);
                                BindUtf8(stUp, 3, title, allocs);
                                BindUtf8(stUp, 4, normTitle, allocs);
                                SqliteNative.sqlite3_bind_int(stUp, 5, slides.Count);
                                SqliteNative.sqlite3_bind_int(stUp, 6, hasCh);
                                SqliteNative.sqlite3_bind_int(stUp, 7, hasFin);
                                SqliteNative.sqlite3_bind_int(stUp, 8, hasRep);
                                SqliteNative.sqlite3_bind_int(stUp, 9, hIdx);
                                BindUtf8(stUp, 10, now, allocs);
                                SqliteNative.sqlite3_bind_int64(stUp, 11, existingId);
                                SqliteNative.sqlite3_step(stUp);
                            }
                            finally { SqliteNative.sqlite3_finalize(stUp); }

                            IntPtr stDel = Prepare(db, "DELETE FROM hymn_slides WHERE hymn_id=?");
                            try { SqliteNative.sqlite3_bind_int64(stDel, 1, existingId); SqliteNative.sqlite3_step(stDel); }
                            finally { SqliteNative.sqlite3_finalize(stDel); }
                            hid = existingId;
                            updatedCnt++;
                        }
                        else
                        {
                            IntPtr stIn = Prepare(db, "INSERT INTO hymns (collection_id, uid, number, title, norm_title, slide_count, has_chorus, has_final, has_repeats, is_custom_edited, source, sort_order, updated_at) VALUES (?,?,?,?,?,?,?,?,?,0,'pptx-update',?,?)");
                            try
                            {
                                SqliteNative.sqlite3_bind_int64(stIn, 1, targetColId);
                                BindUtf8(stIn, 2, uid, allocs);
                                BindUtf8(stIn, 3, num, allocs);
                                BindUtf8(stIn, 4, title, allocs);
                                BindUtf8(stIn, 5, normTitle, allocs);
                                SqliteNative.sqlite3_bind_int(stIn, 6, slides.Count);
                                SqliteNative.sqlite3_bind_int(stIn, 7, hasCh);
                                SqliteNative.sqlite3_bind_int(stIn, 8, hasFin);
                                SqliteNative.sqlite3_bind_int(stIn, 9, hasRep);
                                SqliteNative.sqlite3_bind_int(stIn, 10, hIdx);
                                BindUtf8(stIn, 11, now, allocs);
                                SqliteNative.sqlite3_step(stIn);
                                hid = SqliteNative.sqlite3_last_insert_rowid(db);
                            }
                            finally { SqliteNative.sqlite3_finalize(stIn); }
                            insertedCnt++;
                        }

                        for (int sIdx = 0; sIdx < slides.Count; sIdx++)
                        {
                            Dictionary<string, object> sl = slides[sIdx];
                            IntPtr stSl = Prepare(db, "INSERT INTO hymn_slides (hymn_id, slide_index, slide_role, slide_label, raw_text, rendered_html, annotations_json, updated_at) VALUES (?,?,?,?,?,?,?,?)");
                            try
                            {
                                SqliteNative.sqlite3_bind_int64(stSl, 1, hid);
                                SqliteNative.sqlite3_bind_int(stSl, 2, sIdx);
                                BindUtf8(stSl, 3, Convert.ToString(sl["role"]), allocs);
                                BindUtf8(stSl, 4, Convert.ToString(sl["label"]), allocs);
                                BindUtf8(stSl, 5, Convert.ToString(sl["rawText"]), allocs);
                                BindUtf8(stSl, 6, Convert.ToString(sl["renderedHtml"]), allocs);
                                BindUtf8(stSl, 7, js.Serialize(sl["annotations"]), allocs);
                                BindUtf8(stSl, 8, now, allocs);
                                SqliteNative.sqlite3_step(stSl);
                            }
                            finally { SqliteNative.sqlite3_finalize(stSl); }
                        }
                    }

                    ExecSql(db, "INSERT OR REPLACE INTO app_meta (key, value) VALUES ('edition', '" + ed.Replace("'", "''") + "');");
                    ExecSql(db, "INSERT OR REPLACE INTO app_meta (key, value) VALUES ('updated_at', '" + now + "');");
                    ExecSql(db, "COMMIT;");
                }
                catch
                {
                    try { ExecSql(db, "ROLLBACK;"); } catch { }
                    throw;
                }
                finally
                {
                    foreach (IntPtr p in allocs) Marshal.FreeHGlobal(p);
                    SqliteNative.sqlite3_close_v2(db);
                }
            }

            return new Dictionary<string, object>
            {
                { "ok", true },
                { "mode", "update_primary" },
                { "collectionId", targetColId },
                { "importedCount", insertedCnt },
                { "updatedCount", updatedCnt },
                { "skippedCustom", skippedCustom },
                { "totalProcessed", hymnsList.Count }
            };
        }

        private List<string> AllCandidateDbPaths()
        {
            List<string> all = new List<string>();
            HashSet<string> seen = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
            Action<string> addPath = delegate(string p)
            {
                if (string.IsNullOrEmpty(p) || !File.Exists(p)) return;
                string full = Path.GetFullPath(p);
                if (seen.Add(full)) all.Add(full);
            };
            addPath(_dbPath);
            foreach (string u in ResolveUserDbPaths()) addPath(u);
            foreach (string c in ResolveCiasDbPaths()) addPath(c);
            return all;
        }

        private string FindCollectionOwnerDbPath(long collectionId)
        {
            if (collectionId <= 0) return null;
            foreach (string cand in AllCandidateDbPaths())
            {
                IntPtr db = OpenReadOnlyDb(cand);
                if (db == IntPtr.Zero) continue;
                try
                {
                    IntPtr st = Prepare(db, "SELECT 1 FROM collections WHERE id = ? LIMIT 1");
                    try
                    {
                        SqliteNative.sqlite3_bind_int64(st, 1, collectionId);
                        if (SqliteNative.sqlite3_step(st) == SqliteNative.SQLITE_ROW) return cand;
                    }
                    finally { SqliteNative.sqlite3_finalize(st); }
                }
                catch { }
                finally { SqliteNative.sqlite3_close_v2(db); }
            }
            return null;
        }

        public bool DeleteHymn(long hymnId)
        {
            return DeleteHymn(hymnId, null);
        }

        public bool DeleteHymn(long hymnId, string uid)
        {
            string cleanUid = (uid ?? "").Trim();
            if (hymnId <= 0 && string.IsNullOrEmpty(cleanUid)) return false;
            int totalDeleted = 0;
            lock (_dbSync)
            {
                foreach (string dbFile in AllCandidateDbPaths())
                {
                    IntPtr db = OpenWritableDb(dbFile);
                    if (db == IntPtr.Zero) continue;
                    List<IntPtr> allocs = new List<IntPtr>();
                    try
                    {
                        ExecSql(db, "PRAGMA foreign_keys = ON; BEGIN IMMEDIATE;");
                        if (hymnId > 0)
                        {
                            IntPtr stDelSl = Prepare(db, "DELETE FROM hymn_slides WHERE hymn_id = ?");
                            try { SqliteNative.sqlite3_bind_int64(stDelSl, 1, hymnId); SqliteNative.sqlite3_step(stDelSl); }
                            finally { SqliteNative.sqlite3_finalize(stDelSl); }

                            IntPtr st = Prepare(db, "DELETE FROM hymns WHERE id = ?");
                            try
                            {
                                SqliteNative.sqlite3_bind_int64(st, 1, hymnId);
                                if (SqliteNative.sqlite3_step(st) == SqliteNative.SQLITE_DONE)
                                    totalDeleted += SqliteNative.sqlite3_changes(db);
                            }
                            finally { SqliteNative.sqlite3_finalize(st); }
                        }
                        else
                        {
                            IntPtr stDelSl = Prepare(db, "DELETE FROM hymn_slides WHERE hymn_id IN (SELECT id FROM hymns WHERE uid = ?)");
                            try { BindUtf8(stDelSl, 1, cleanUid, allocs); SqliteNative.sqlite3_step(stDelSl); }
                            finally { SqliteNative.sqlite3_finalize(stDelSl); }

                            IntPtr st = Prepare(db, "DELETE FROM hymns WHERE uid = ?");
                            try
                            {
                                BindUtf8(st, 1, cleanUid, allocs);
                                if (SqliteNative.sqlite3_step(st) == SqliteNative.SQLITE_DONE)
                                    totalDeleted += SqliteNative.sqlite3_changes(db);
                            }
                            finally { SqliteNative.sqlite3_finalize(st); }
                        }
                        ExecSql(db, "COMMIT;");
                    }
                    catch
                    {
                        try { ExecSql(db, "ROLLBACK;"); } catch { }
                    }
                    finally
                    {
                        foreach (IntPtr p in allocs) Marshal.FreeHGlobal(p);
                        SqliteNative.sqlite3_close_v2(db);
                    }
                }
            }
            return totalDeleted > 0;
        }

        public bool DeleteCollection(long collectionId)
        {
            if (collectionId <= 0) return false;
            int totalDeleted = 0;
            lock (_dbSync)
            {
                foreach (string dbFile in AllCandidateDbPaths())
                {
                    IntPtr db = OpenWritableDb(dbFile);
                    if (db == IntPtr.Zero) continue;
                    try
                    {
                        ExecSql(db, "PRAGMA foreign_keys = ON; BEGIN IMMEDIATE;");
                        IntPtr stSl = Prepare(db, "DELETE FROM hymn_slides WHERE hymn_id IN (SELECT id FROM hymns WHERE collection_id = ?)");
                        try { SqliteNative.sqlite3_bind_int64(stSl, 1, collectionId); SqliteNative.sqlite3_step(stSl); }
                        finally { SqliteNative.sqlite3_finalize(stSl); }

                        IntPtr stHy = Prepare(db, "DELETE FROM hymns WHERE collection_id = ?");
                        try
                        {
                            SqliteNative.sqlite3_bind_int64(stHy, 1, collectionId);
                            if (SqliteNative.sqlite3_step(stHy) == SqliteNative.SQLITE_DONE)
                                totalDeleted += SqliteNative.sqlite3_changes(db);
                        }
                        finally { SqliteNative.sqlite3_finalize(stHy); }

                        IntPtr stAs = Prepare(db, "DELETE FROM collection_assets WHERE collection_id = ?");
                        try
                        {
                            SqliteNative.sqlite3_bind_int64(stAs, 1, collectionId);
                            if (SqliteNative.sqlite3_step(stAs) == SqliteNative.SQLITE_DONE)
                                totalDeleted += SqliteNative.sqlite3_changes(db);
                        }
                        finally { SqliteNative.sqlite3_finalize(stAs); }

                        IntPtr stCol = Prepare(db, "DELETE FROM collections WHERE id = ?");
                        try
                        {
                            SqliteNative.sqlite3_bind_int64(stCol, 1, collectionId);
                            if (SqliteNative.sqlite3_step(stCol) == SqliteNative.SQLITE_DONE)
                                totalDeleted += SqliteNative.sqlite3_changes(db);
                        }
                        finally { SqliteNative.sqlite3_finalize(stCol); }

                        ExecSql(db, "COMMIT;");
                    }
                    catch
                    {
                        try { ExecSql(db, "ROLLBACK;"); } catch { }
                    }
                    finally { SqliteNative.sqlite3_close_v2(db); }
                }
            }
            return totalDeleted > 0;
        }

        public Dictionary<string, object> RenameCollection(long collectionId, string name)
        {
            if (collectionId <= 0) throw new ArgumentException("ID de pasta inválido.");
            string cleanName = (name ?? "").Trim();
            if (string.IsNullOrEmpty(cleanName)) throw new ArgumentException("Nome de pasta inválido.");
            string now = DateTime.UtcNow.ToString("o");
            int updated = 0;

            lock (_dbSync)
            {
                foreach (string dbFile in AllCandidateDbPaths())
                {
                    IntPtr db = OpenWritableDb(dbFile);
                    if (db == IntPtr.Zero) continue;
                    List<IntPtr> allocs = new List<IntPtr>();
                    try
                    {
                        IntPtr st = Prepare(db, "UPDATE collections SET name = ?, updated_at = ? WHERE id = ?");
                        try
                        {
                            BindUtf8(st, 1, cleanName, allocs);
                            BindUtf8(st, 2, now, allocs);
                            SqliteNative.sqlite3_bind_int64(st, 3, collectionId);
                            if (SqliteNative.sqlite3_step(st) == SqliteNative.SQLITE_DONE)
                                updated += SqliteNative.sqlite3_changes(db);
                        }
                        finally { SqliteNative.sqlite3_finalize(st); }
                    }
                    finally
                    {
                        foreach (IntPtr p in allocs) Marshal.FreeHGlobal(p);
                        SqliteNative.sqlite3_close_v2(db);
                    }
                }
            }

            return new Dictionary<string, object>
            {
                { "id", collectionId },
                { "name", cleanName },
                { "updated", updated > 0 }
            };
        }

        public Dictionary<string, object> CreateCollection(string name, string edition)
        {
            string cleanName = (name ?? "").Trim();
            if (string.IsNullOrEmpty(cleanName)) throw new ArgumentException("Nome de pasta inválido.");
            string slug = Regex.Replace(NormalizeSearchText(cleanName), @"[^a-z0-9]+", "-").Trim('-');
            if (string.IsNullOrEmpty(slug)) slug = "pasta-" + Guid.NewGuid().ToString("N").Substring(0, 6);
            string now = DateTime.UtcNow.ToString("o");
            long maxColId = 2000;
            int maxSort = 9;

            lock (_dbSync)
            {
                foreach (string cand in AllCandidateDbPaths())
                {
                    IntPtr rdb = OpenReadOnlyDb(cand);
                    if (rdb == IntPtr.Zero) continue;
                    try
                    {
                        IntPtr stOrd = Prepare(rdb, "SELECT COALESCE(MAX(id), 0), COALESCE(MAX(sort_order), 0) FROM collections");
                        try
                        {
                            if (SqliteNative.sqlite3_step(stOrd) == SqliteNative.SQLITE_ROW)
                            {
                                long mid = SqliteNative.sqlite3_column_int64(stOrd, 0);
                                int mord = SqliteNative.sqlite3_column_int(stOrd, 1);
                                if (mid > maxColId) maxColId = mid;
                                if (mord > maxSort) maxSort = mord;
                            }
                        }
                        finally { SqliteNative.sqlite3_finalize(stOrd); }
                    }
                    catch { }
                    finally { SqliteNative.sqlite3_close_v2(rdb); }
                }

                long newId = maxColId + 1L;
                int sortOrder = maxSort + 1;

                int shardIdx;
                string shardPath;
                IntPtr db = OpenWritableUserShardDb(out shardIdx, out shardPath);
                List<IntPtr> allocs = new List<IntPtr>();
                try
                {
                    string finalSlug = slug + "-" + newId;
                    IntPtr stIn = Prepare(db, "INSERT INTO collections (id, slug, name, edition, is_primary, sort_order, updated_at) VALUES (?, ?, ?, ?, 0, ?, ?)");
                    try
                    {
                        SqliteNative.sqlite3_bind_int64(stIn, 1, newId);
                        BindUtf8(stIn, 2, finalSlug, allocs);
                        BindUtf8(stIn, 3, cleanName, allocs);
                        BindUtf8(stIn, 4, string.IsNullOrEmpty(edition) ? "user" : edition, allocs);
                        SqliteNative.sqlite3_bind_int(stIn, 5, sortOrder);
                        BindUtf8(stIn, 6, now, allocs);
                        SqliteNative.sqlite3_step(stIn);
                    }
                    finally { SqliteNative.sqlite3_finalize(stIn); }

                    return new Dictionary<string, object>
                    {
                        { "id", newId }, { "slug", finalSlug }, { "name", cleanName },
                        { "edition", string.IsNullOrEmpty(edition) ? "user" : edition },
                        { "isPrimary", false }, { "sortOrder", sortOrder }
                    };
                }
                finally
                {
                    foreach (IntPtr p in allocs) Marshal.FreeHGlobal(p);
                    SqliteNative.sqlite3_close_v2(db);
                }
            }
        }

        public void SaveCollectionAssets(long collectionId, object[] mediaArr, object[] warningsArr)
        {
            if (collectionId <= 0) return;
            JavaScriptSerializer js = CreateSerializer();
            string now = DateTime.UtcNow.ToString("o");
            lock (_dbSync)
            {
                string ownerDb = FindCollectionOwnerDbPath(collectionId);
                IntPtr db = !string.IsNullOrEmpty(ownerDb) ? OpenOrCreateDbAt(ownerDb) : OpenDb();
                EnsureSchemaOnDb(db);
                List<IntPtr> allocs = new List<IntPtr>();
                try
                {
                    ExecSql(db, "BEGIN IMMEDIATE;");
                    IntPtr stDel = Prepare(db, "DELETE FROM collection_assets WHERE collection_id = ?");
                    try { SqliteNative.sqlite3_bind_int64(stDel, 1, collectionId); SqliteNative.sqlite3_step(stDel); }
                    finally { SqliteNative.sqlite3_finalize(stDel); }

                    int order = 0;
                    if (mediaArr != null)
                    {
                        foreach (object item in mediaArr)
                        {
                            Dictionary<string, object> d = item as Dictionary<string, object>;
                            string nm = (d != null && d.ContainsKey("name")) ? Convert.ToString(d["name"]) : "Mídia";
                            IntPtr stIn = Prepare(db, "INSERT INTO collection_assets (collection_id, asset_type, name, payload_json, sort_order, updated_at) VALUES (?, 'media', ?, ?, ?, ?)");
                            try
                            {
                                SqliteNative.sqlite3_bind_int64(stIn, 1, collectionId);
                                BindUtf8(stIn, 2, nm, allocs);
                                BindUtf8(stIn, 3, js.Serialize(item), allocs);
                                SqliteNative.sqlite3_bind_int(stIn, 4, order++);
                                BindUtf8(stIn, 5, now, allocs);
                                SqliteNative.sqlite3_step(stIn);
                            }
                            finally { SqliteNative.sqlite3_finalize(stIn); }
                        }
                    }

                    order = 0;
                    if (warningsArr != null)
                    {
                        foreach (object item in warningsArr)
                        {
                            Dictionary<string, object> d = item as Dictionary<string, object>;
                            string nm = (d != null && d.ContainsKey("name")) ? Convert.ToString(d["name"]) : "Aviso";
                            IntPtr stIn = Prepare(db, "INSERT INTO collection_assets (collection_id, asset_type, name, payload_json, sort_order, updated_at) VALUES (?, 'warning', ?, ?, ?, ?)");
                            try
                            {
                                SqliteNative.sqlite3_bind_int64(stIn, 1, collectionId);
                                BindUtf8(stIn, 2, nm, allocs);
                                BindUtf8(stIn, 3, js.Serialize(item), allocs);
                                SqliteNative.sqlite3_bind_int(stIn, 4, order++);
                                BindUtf8(stIn, 5, now, allocs);
                                SqliteNative.sqlite3_step(stIn);
                            }
                            finally { SqliteNative.sqlite3_finalize(stIn); }
                        }
                    }
                    ExecSql(db, "COMMIT;");
                }
                catch
                {
                    try { ExecSql(db, "ROLLBACK;"); } catch { }
                    throw;
                }
                finally
                {
                    foreach (IntPtr p in allocs) Marshal.FreeHGlobal(p);
                    SqliteNative.sqlite3_close_v2(db);
                }
            }
        }

        private class DiffSlideRow
        {
            public long HymnId;
            public int SlideIndex;
            public string Role;
            public string Label;
            public string RawText;
            public string RenderedHtml;
            public string AnnotationsJson;
            public string UpdatedAt;
        }

        private class DiffHymnRow
        {
            public long Id;
            public long CollectionId;
            public string CollectionSlug;
            public string Uid;
            public string Number;
            public string Title;
            public string NormTitle;
            public int SlideCount;
            public int HasChorus;
            public int HasFinal;
            public int HasRepeats;
            public int IsCustomEdited;
            public string Source;
            public int SortOrder;
            public string UpdatedAt;
            public List<DiffSlideRow> Slides = new List<DiffSlideRow>();
            public string Fingerprint;
        }

        private static string ComputeHymnFingerprint(DiffHymnRow h)
        {
            StringBuilder sb = new StringBuilder();
            sb.Append(h.CollectionSlug ?? "").Append('|')
              .Append(h.Number ?? "").Append('|')
              .Append(h.Title ?? "").Append('|')
              .Append(h.SlideCount).Append('|');
            for (int i = 0; i < h.Slides.Count; i++)
            {
                DiffSlideRow s = h.Slides[i];
                sb.Append(s.SlideIndex).Append(':').Append(s.Role ?? "").Append(':')
                  .Append(s.Label ?? "").Append(':').Append(s.RawText ?? "").Append(':')
                  .Append(s.AnnotationsJson ?? "[]").Append(':').Append(s.RenderedHtml ?? "").Append('\n');
            }
            using (SHA256 sha = SHA256.Create())
            {
                byte[] hash = sha.ComputeHash(Encoding.UTF8.GetBytes(sb.ToString()));
                return Convert.ToBase64String(hash);
            }
        }

        private static Dictionary<long, DiffHymnRow> LoadDbHymnsSnapshot(IntPtr db, string dbAlias)
        {
            Dictionary<long, DiffHymnRow> byId = new Dictionary<long, DiffHymnRow>();
            string pfx = string.IsNullOrEmpty(dbAlias) ? "" : (dbAlias + ".");
            IntPtr stH = Prepare(db,
                "SELECT h.id, h.collection_id, COALESCE(c.slug,''), h.uid, COALESCE(h.number,''), COALESCE(h.title,''), " +
                "COALESCE(h.norm_title,''), h.slide_count, h.has_chorus, h.has_final, h.has_repeats, h.is_custom_edited, " +
                "COALESCE(h.source,'system'), h.sort_order, COALESCE(h.updated_at,'') " +
                "FROM " + pfx + "hymns h LEFT JOIN " + pfx + "collections c ON c.id = h.collection_id");
            try
            {
                while (SqliteNative.sqlite3_step(stH) == SqliteNative.SQLITE_ROW)
                {
                    DiffHymnRow r = new DiffHymnRow
                    {
                        Id = SqliteNative.sqlite3_column_int64(stH, 0),
                        CollectionId = SqliteNative.sqlite3_column_int64(stH, 1),
                        CollectionSlug = SqliteNative.ReadUtf8Column(stH, 2),
                        Uid = SqliteNative.ReadUtf8Column(stH, 3),
                        Number = SqliteNative.ReadUtf8Column(stH, 4),
                        Title = SqliteNative.ReadUtf8Column(stH, 5),
                        NormTitle = SqliteNative.ReadUtf8Column(stH, 6),
                        SlideCount = SqliteNative.sqlite3_column_int(stH, 7),
                        HasChorus = SqliteNative.sqlite3_column_int(stH, 8),
                        HasFinal = SqliteNative.sqlite3_column_int(stH, 9),
                        HasRepeats = SqliteNative.sqlite3_column_int(stH, 10),
                        IsCustomEdited = SqliteNative.sqlite3_column_int(stH, 11),
                        Source = SqliteNative.ReadUtf8Column(stH, 12),
                        SortOrder = SqliteNative.sqlite3_column_int(stH, 13),
                        UpdatedAt = SqliteNative.ReadUtf8Column(stH, 14)
                    };
                    if (!string.IsNullOrEmpty(r.Uid)) byId[r.Id] = r;
                }
            }
            finally { SqliteNative.sqlite3_finalize(stH); }

            IntPtr stS = Prepare(db,
                "SELECT hymn_id, slide_index, COALESCE(slide_role,'verse'), COALESCE(slide_label,''), " +
                "COALESCE(raw_text,''), COALESCE(rendered_html,''), COALESCE(annotations_json,'[]'), COALESCE(updated_at,'') " +
                "FROM " + pfx + "hymn_slides ORDER BY hymn_id ASC, slide_index ASC");
            try
            {
                while (SqliteNative.sqlite3_step(stS) == SqliteNative.SQLITE_ROW)
                {
                    long hid = SqliteNative.sqlite3_column_int64(stS, 0);
                    DiffHymnRow parent;
                    if (!byId.TryGetValue(hid, out parent)) continue;
                    parent.Slides.Add(new DiffSlideRow
                    {
                        HymnId = hid,
                        SlideIndex = SqliteNative.sqlite3_column_int(stS, 1),
                        Role = SqliteNative.ReadUtf8Column(stS, 2),
                        Label = SqliteNative.ReadUtf8Column(stS, 3),
                        RawText = SqliteNative.ReadUtf8Column(stS, 4),
                        RenderedHtml = SqliteNative.ReadUtf8Column(stS, 5),
                        AnnotationsJson = SqliteNative.ReadUtf8Column(stS, 6),
                        UpdatedAt = SqliteNative.ReadUtf8Column(stS, 7)
                    });
                }
            }
            finally { SqliteNative.sqlite3_finalize(stS); }

            foreach (DiffHymnRow row in byId.Values)
                row.Fingerprint = ComputeHymnFingerprint(row);
            return byId;
        }

        private static bool TableExists(IntPtr db, string dbAlias, string tableName)
        {
            string pfx = string.IsNullOrEmpty(dbAlias) ? "sqlite_master" : (dbAlias + ".sqlite_master");
            IntPtr st = Prepare(db, "SELECT 1 FROM " + pfx + " WHERE type='table' AND name=? LIMIT 1");
            List<IntPtr> allocs = new List<IntPtr>();
            try
            {
                BindUtf8(st, 1, tableName, allocs);
                return SqliteNative.sqlite3_step(st) == SqliteNative.SQLITE_ROW;
            }
            finally
            {
                SqliteNative.sqlite3_finalize(st);
                foreach (IntPtr p in allocs) Marshal.FreeHGlobal(p);
            }
        }

        public static void MergeIncomingDatabase(string liveDbPath, string incomingDbPath, SystemFileLogger logger)
        {
            MergeIncomingDatabaseIncremental(liveDbPath, incomingDbPath, true, logger);
        }

        public static DbMergeSummary MergeIncomingDatabaseIncremental(string liveDbPath, string incomingDbPath, bool removeDeletedOfficial, SystemFileLogger logger)
        {
            DbMergeSummary summary = new DbMergeSummary { TargetFile = Path.GetFileName(liveDbPath ?? "") };
            if (string.IsNullOrEmpty(liveDbPath) || string.IsNullOrEmpty(incomingDbPath) || !File.Exists(incomingDbPath))
            {
                summary.Ok = false;
                summary.Error = "Arquivo de entrada não encontrado.";
                return summary;
            }
            if (!File.Exists(liveDbPath))
            {
                string dir = Path.GetDirectoryName(liveDbPath);
                if (!string.IsNullOrEmpty(dir) && !Directory.Exists(dir)) Directory.CreateDirectory(dir);
                File.Copy(incomingDbPath, liveDbPath, true);
                IntPtr pNew = SqliteNative.AllocUtf8(liveDbPath);
                IntPtr dbNew = IntPtr.Zero;
                try
                {
                    if (SqliteNative.sqlite3_open_v2(pNew, out dbNew, SqliteNative.SQLITE_OPEN_READONLY, IntPtr.Zero) == SqliteNative.SQLITE_OK)
                    {
                        IntPtr stC = Prepare(dbNew, "SELECT COUNT(*) FROM hymns");
                        try { if (SqliteNative.sqlite3_step(stC) == SqliteNative.SQLITE_ROW) summary.Added = SqliteNative.sqlite3_column_int(stC, 0); }
                        finally { SqliteNative.sqlite3_finalize(stC); }
                    }
                }
                finally
                {
                    if (dbNew != IntPtr.Zero) SqliteNative.sqlite3_close_v2(dbNew);
                    Marshal.FreeHGlobal(pNew);
                }
                summary.DbFilesTouched = 1;
                return summary;
            }

            IntPtr pPath = SqliteNative.AllocUtf8(liveDbPath);
            IntPtr db = IntPtr.Zero;
            List<IntPtr> allocs = new List<IntPtr>();
            try
            {
                if (SqliteNative.sqlite3_open_v2(pPath, out db, SqliteNative.SQLITE_OPEN_READWRITE, IntPtr.Zero) != SqliteNative.SQLITE_OK)
                {
                    summary.Ok = false;
                    summary.Error = "Não foi possível abrir o banco local.";
                    return summary;
                }
                SqliteNative.sqlite3_busy_timeout(db, 5000);
                ExecSql(db, "PRAGMA foreign_keys = ON;");

                IntPtr stAttach = Prepare(db, "ATTACH DATABASE ? AS inc");
                try
                {
                    BindUtf8(stAttach, 1, incomingDbPath, allocs);
                    SqliteNative.sqlite3_step(stAttach);
                }
                finally { SqliteNative.sqlite3_finalize(stAttach); }

                ExecSql(db, "BEGIN IMMEDIATE;");
                ExecSql(db,
                    "INSERT OR IGNORE INTO collections (slug, name, edition, is_primary, sort_order, updated_at) " +
                    "SELECT slug, name, edition, is_primary, sort_order, updated_at FROM inc.collections;" +
                    "UPDATE collections SET name = (SELECT name FROM inc.collections c2 WHERE c2.slug = collections.slug), " +
                    "edition = (SELECT edition FROM inc.collections c2 WHERE c2.slug = collections.slug), " +
                    "is_primary = (SELECT is_primary FROM inc.collections c2 WHERE c2.slug = collections.slug), " +
                    "sort_order = (SELECT sort_order FROM inc.collections c2 WHERE c2.slug = collections.slug) " +
                    "WHERE slug IN (SELECT slug FROM inc.collections);");

                HashSet<string> incColSlugs = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
                Dictionary<string, long> mainColIdBySlug = new Dictionary<string, long>(StringComparer.OrdinalIgnoreCase);
                IntPtr stIncC = Prepare(db, "SELECT slug FROM inc.collections");
                try
                {
                    while (SqliteNative.sqlite3_step(stIncC) == SqliteNative.SQLITE_ROW)
                    {
                        string sl = SqliteNative.ReadUtf8Column(stIncC, 0);
                        if (!string.IsNullOrEmpty(sl)) incColSlugs.Add(sl);
                    }
                }
                finally { SqliteNative.sqlite3_finalize(stIncC); }

                IntPtr stMainC = Prepare(db, "SELECT id, slug FROM collections");
                try
                {
                    while (SqliteNative.sqlite3_step(stMainC) == SqliteNative.SQLITE_ROW)
                    {
                        long cid = SqliteNative.sqlite3_column_int64(stMainC, 0);
                        string sl = SqliteNative.ReadUtf8Column(stMainC, 1);
                        if (!string.IsNullOrEmpty(sl)) mainColIdBySlug[sl] = cid;
                    }
                }
                finally { SqliteNative.sqlite3_finalize(stMainC); }

                Dictionary<long, DiffHymnRow> liveById = LoadDbHymnsSnapshot(db, null);
                Dictionary<long, DiffHymnRow> incById = LoadDbHymnsSnapshot(db, "inc");
                Dictionary<string, DiffHymnRow> incByUid = new Dictionary<string, DiffHymnRow>(StringComparer.Ordinal);
                foreach (DiffHymnRow ir in incById.Values)
                {
                    if (!string.IsNullOrEmpty(ir.Uid)) incByUid[ir.Uid] = ir;
                }

                HashSet<string> handledUids = new HashSet<string>(StringComparer.Ordinal);
                HashSet<long> usedIds = new HashSet<long>(liveById.Keys);
                long maxId = 0;
                foreach (long idVal in usedIds) if (idVal > maxId) maxId = idVal;

                foreach (DiffHymnRow lh in liveById.Values)
                {
                    bool isProtected = (lh.IsCustomEdited != 0) || string.Equals(lh.Source, "user", StringComparison.OrdinalIgnoreCase);
                    if (isProtected)
                    {
                        handledUids.Add(lh.Uid);
                        summary.Preserved++;
                        continue;
                    }

                    DiffHymnRow incH;
                    if (incByUid.TryGetValue(lh.Uid, out incH))
                    {
                        handledUids.Add(lh.Uid);
                        if (string.Equals(lh.Fingerprint, incH.Fingerprint, StringComparison.Ordinal))
                        {
                            summary.Unchanged++;
                            continue;
                        }

                        long targetColId = lh.CollectionId;
                        long mappedCid;
                        if (!string.IsNullOrEmpty(incH.CollectionSlug) && mainColIdBySlug.TryGetValue(incH.CollectionSlug, out mappedCid))
                            targetColId = mappedCid;

                        IntPtr stUpd = Prepare(db,
                            "UPDATE hymns SET collection_id=?, number=?, title=?, norm_title=?, slide_count=?, " +
                            "has_chorus=?, has_final=?, has_repeats=?, source=?, sort_order=?, updated_at=? WHERE id=?");
                        try
                        {
                            SqliteNative.sqlite3_bind_int64(stUpd, 1, targetColId);
                            BindUtf8(stUpd, 2, incH.Number ?? "", allocs);
                            BindUtf8(stUpd, 3, incH.Title ?? "", allocs);
                            BindUtf8(stUpd, 4, incH.NormTitle ?? "", allocs);
                            SqliteNative.sqlite3_bind_int(stUpd, 5, incH.SlideCount);
                            SqliteNative.sqlite3_bind_int(stUpd, 6, incH.HasChorus);
                            SqliteNative.sqlite3_bind_int(stUpd, 7, incH.HasFinal);
                            SqliteNative.sqlite3_bind_int(stUpd, 8, incH.HasRepeats);
                            BindUtf8(stUpd, 9, string.IsNullOrEmpty(incH.Source) ? "system" : incH.Source, allocs);
                            SqliteNative.sqlite3_bind_int(stUpd, 10, incH.SortOrder);
                            BindUtf8(stUpd, 11, incH.UpdatedAt ?? "", allocs);
                            SqliteNative.sqlite3_bind_int64(stUpd, 12, lh.Id);
                            SqliteNative.sqlite3_step(stUpd);
                        }
                        finally { SqliteNative.sqlite3_finalize(stUpd); }

                        IntPtr stDelSl = Prepare(db, "DELETE FROM hymn_slides WHERE hymn_id=?");
                        try
                        {
                            SqliteNative.sqlite3_bind_int64(stDelSl, 1, lh.Id);
                            SqliteNative.sqlite3_step(stDelSl);
                        }
                        finally { SqliteNative.sqlite3_finalize(stDelSl); }

                        for (int si = 0; si < incH.Slides.Count; si++)
                        {
                            DiffSlideRow sl = incH.Slides[si];
                            IntPtr stInSl = Prepare(db,
                                "INSERT INTO hymn_slides (hymn_id, slide_index, slide_role, slide_label, raw_text, rendered_html, annotations_json, updated_at) " +
                                "VALUES (?, ?, ?, ?, ?, ?, ?, ?)");
                            try
                            {
                                SqliteNative.sqlite3_bind_int64(stInSl, 1, lh.Id);
                                SqliteNative.sqlite3_bind_int(stInSl, 2, sl.SlideIndex);
                                BindUtf8(stInSl, 3, sl.Role ?? "verse", allocs);
                                BindUtf8(stInSl, 4, sl.Label ?? "", allocs);
                                BindUtf8(stInSl, 5, sl.RawText ?? "", allocs);
                                BindUtf8(stInSl, 6, sl.RenderedHtml ?? "", allocs);
                                BindUtf8(stInSl, 7, sl.AnnotationsJson ?? "[]", allocs);
                                BindUtf8(stInSl, 8, sl.UpdatedAt ?? "", allocs);
                                SqliteNative.sqlite3_step(stInSl);
                            }
                            finally { SqliteNative.sqlite3_finalize(stInSl); }
                        }
                        summary.Updated++;
                    }
                    else if (removeDeletedOfficial && incColSlugs.Contains(lh.CollectionSlug))
                    {
                        IntPtr stDelSl2 = Prepare(db, "DELETE FROM hymn_slides WHERE hymn_id=?");
                        try
                        {
                            SqliteNative.sqlite3_bind_int64(stDelSl2, 1, lh.Id);
                            SqliteNative.sqlite3_step(stDelSl2);
                        }
                        finally { SqliteNative.sqlite3_finalize(stDelSl2); }

                        IntPtr stDelH = Prepare(db, "DELETE FROM hymns WHERE id=?");
                        try
                        {
                            SqliteNative.sqlite3_bind_int64(stDelH, 1, lh.Id);
                            SqliteNative.sqlite3_step(stDelH);
                        }
                        finally { SqliteNative.sqlite3_finalize(stDelH); }
                        usedIds.Remove(lh.Id);
                        summary.Removed++;
                    }
                    else
                    {
                        summary.Preserved++;
                    }
                }

                foreach (DiffHymnRow incH in incById.Values)
                {
                    if (handledUids.Contains(incH.Uid)) continue;
                    long targetColId = 0;
                    if (!string.IsNullOrEmpty(incH.CollectionSlug)) mainColIdBySlug.TryGetValue(incH.CollectionSlug, out targetColId);
                    if (targetColId <= 0)
                    {
                        foreach (long anyCid in mainColIdBySlug.Values) { targetColId = anyCid; break; }
                    }
                    if (targetColId <= 0) continue;

                    long newId = (incH.Id > 0 && !usedIds.Contains(incH.Id)) ? incH.Id : (++maxId);
                    if (newId > maxId) maxId = newId;
                    usedIds.Add(newId);

                    IntPtr stInsH = Prepare(db,
                        "INSERT INTO hymns (id, collection_id, uid, number, title, norm_title, slide_count, has_chorus, has_final, has_repeats, is_custom_edited, source, sort_order, updated_at) " +
                        "VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?, ?)");
                    try
                    {
                        SqliteNative.sqlite3_bind_int64(stInsH, 1, newId);
                        SqliteNative.sqlite3_bind_int64(stInsH, 2, targetColId);
                        BindUtf8(stInsH, 3, incH.Uid ?? "", allocs);
                        BindUtf8(stInsH, 4, incH.Number ?? "", allocs);
                        BindUtf8(stInsH, 5, incH.Title ?? "", allocs);
                        BindUtf8(stInsH, 6, incH.NormTitle ?? "", allocs);
                        SqliteNative.sqlite3_bind_int(stInsH, 7, incH.SlideCount);
                        SqliteNative.sqlite3_bind_int(stInsH, 8, incH.HasChorus);
                        SqliteNative.sqlite3_bind_int(stInsH, 9, incH.HasFinal);
                        SqliteNative.sqlite3_bind_int(stInsH, 10, incH.HasRepeats);
                        BindUtf8(stInsH, 11, string.IsNullOrEmpty(incH.Source) ? "system" : incH.Source, allocs);
                        SqliteNative.sqlite3_bind_int(stInsH, 12, incH.SortOrder);
                        BindUtf8(stInsH, 13, incH.UpdatedAt ?? "", allocs);
                        SqliteNative.sqlite3_step(stInsH);
                    }
                    finally { SqliteNative.sqlite3_finalize(stInsH); }

                    for (int si = 0; si < incH.Slides.Count; si++)
                    {
                        DiffSlideRow sl = incH.Slides[si];
                        IntPtr stInSl = Prepare(db,
                            "INSERT INTO hymn_slides (hymn_id, slide_index, slide_role, slide_label, raw_text, rendered_html, annotations_json, updated_at) " +
                            "VALUES (?, ?, ?, ?, ?, ?, ?, ?)");
                        try
                        {
                            SqliteNative.sqlite3_bind_int64(stInSl, 1, newId);
                            SqliteNative.sqlite3_bind_int(stInSl, 2, sl.SlideIndex);
                            BindUtf8(stInSl, 3, sl.Role ?? "verse", allocs);
                            BindUtf8(stInSl, 4, sl.Label ?? "", allocs);
                            BindUtf8(stInSl, 5, sl.RawText ?? "", allocs);
                            BindUtf8(stInSl, 6, sl.RenderedHtml ?? "", allocs);
                            BindUtf8(stInSl, 7, sl.AnnotationsJson ?? "[]", allocs);
                            BindUtf8(stInSl, 8, sl.UpdatedAt ?? "", allocs);
                            SqliteNative.sqlite3_step(stInSl);
                        }
                        finally { SqliteNative.sqlite3_finalize(stInSl); }
                    }
                    summary.Added++;
                }

                if (TableExists(db, null, "media_assets") && TableExists(db, "inc", "media_assets"))
                {
                    ExecSql(db, "INSERT OR IGNORE INTO media_assets (hash, mime_type, ext, data) SELECT hash, mime_type, ext, data FROM inc.media_assets;");
                }

                ExecSql(db, "INSERT OR REPLACE INTO app_meta (key, value) SELECT key, value FROM inc.app_meta;");
                ExecSql(db, "COMMIT;");
                ExecSql(db, "DETACH DATABASE inc;");
                summary.DbFilesTouched = 1;

                if (logger != null)
                {
                    logger.Info("DB_MERGE",
                        string.Format("Update incremental em {0}", Path.GetFileName(liveDbPath)),
                        string.Format("add={0}, upd={1}, rem={2}, pres={3}, unch={4}",
                            summary.Added, summary.Updated, summary.Removed, summary.Preserved, summary.Unchanged));
                }
            }
            catch (Exception ex)
            {
                try { if (db != IntPtr.Zero) ExecSql(db, "ROLLBACK;"); } catch { }
                summary.Ok = false;
                summary.Error = ex.Message;
                if (logger != null) logger.Warn("DB_MERGE", "Falha ao mesclar banco recebido; mantendo banco atual", ex.Message);
            }
            finally
            {
                foreach (IntPtr p in allocs) Marshal.FreeHGlobal(p);
                if (db != IntPtr.Zero) SqliteNative.sqlite3_close_v2(db);
                Marshal.FreeHGlobal(pPath);
            }
            return summary;
        }

        public List<Dictionary<string, object>> ListDatabaseFiles()
        {
            List<Dictionary<string, object>> list = new List<Dictionary<string, object>>();
            if (!Directory.Exists(_dataDir)) return list;
            string[] files = Directory.GetFiles(_dataDir, "*.db");
            Array.Sort(files, StringComparer.OrdinalIgnoreCase);
            for (int i = 0; i < files.Length; i++)
            {
                string f = files[i];
                string fn = Path.GetFileName(f);
                long size = 0;
                int hymnCnt = 0;
                string colNames = "";
                try { size = new FileInfo(f).Length; } catch { }
                IntPtr p = SqliteNative.AllocUtf8(f);
                IntPtr db = IntPtr.Zero;
                try
                {
                    if (SqliteNative.sqlite3_open_v2(p, out db, SqliteNative.SQLITE_OPEN_READONLY, IntPtr.Zero) == SqliteNative.SQLITE_OK)
                    {
                        IntPtr st1 = Prepare(db, "SELECT COUNT(*) FROM hymns");
                        try { if (SqliteNative.sqlite3_step(st1) == SqliteNative.SQLITE_ROW) hymnCnt = SqliteNative.sqlite3_column_int(st1, 0); }
                        finally { SqliteNative.sqlite3_finalize(st1); }

                        List<string> cns = new List<string>();
                        IntPtr st2 = Prepare(db, "SELECT name FROM collections ORDER BY sort_order ASC");
                        try { while (SqliteNative.sqlite3_step(st2) == SqliteNative.SQLITE_ROW) cns.Add(SqliteNative.ReadUtf8Column(st2, 0)); }
                        finally { SqliteNative.sqlite3_finalize(st2); }
                        colNames = string.Join(", ", cns.ToArray());
                    }
                }
                catch { }
                finally
                {
                    if (db != IntPtr.Zero) SqliteNative.sqlite3_close_v2(db);
                    Marshal.FreeHGlobal(p);
                }
                list.Add(new Dictionary<string, object> {
                    { "file", fn },
                    { "sizeBytes", size },
                    { "hymnCount", hymnCnt },
                    { "collections", colNames }
                });
            }
            return list;
        }

        public Dictionary<string, object> MergeLocalDatabaseBytes(string targetKeyOrAuto, byte[] dbBytes, string fileName, bool removeDeletedOfficial, SystemFileLogger logger)
        {
            if (dbBytes == null || dbBytes.Length < 100)
                return new Dictionary<string, object> { { "ok", false }, { "error", "Arquivo .db vazio ou inválido." } };

            string tmpInc = Path.Combine(Path.GetTempPath(), "icm_inc_" + Guid.NewGuid().ToString("N") + ".db");
            try
            {
                File.WriteAllBytes(tmpInc, dbBytes);
                string resolvedName = null;
                string tk = (targetKeyOrAuto ?? "auto").Trim().ToLowerInvariant();
                if (tk != "auto" && tk != "")
                {
                    if (tk == "coletanea" || tk == "coletanea.db") resolvedName = "coletanea.db";
                    else if (tk == "cias_part1.db" || tk == "cias_part1") resolvedName = "cias_part1.db";
                    else if (tk == "cias_part2.db" || tk == "cias_part2") resolvedName = "cias_part2.db";
                    else if (tk == "cias_sem_animacao" || tk == "cias_sem_animacao.db") resolvedName = "cias_sem_animacao.db";
                    else if (tk == "user" || tk == "user_1.db") resolvedName = "user_1.db";
                    else if (Regex.IsMatch(tk, @"^[a-z0-9_\-]+\.db$")) resolvedName = Path.GetFileName(tk);
                }

                if (string.IsNullOrEmpty(resolvedName))
                {
                    string fnLow = Path.GetFileName(fileName ?? "").ToLowerInvariant();
                    if (fnLow.StartsWith("cias_part2")) resolvedName = "cias_part2.db";
                    else if (fnLow.StartsWith("cias_part1")) resolvedName = "cias_part1.db";
                    else if (fnLow.Contains("sem_animacao") || fnLow.Contains("sem-animacao")) resolvedName = "cias_sem_animacao.db";
                    else if (fnLow.StartsWith("user_")) resolvedName = fnLow;
                    else if (fnLow == "coletanea.db") resolvedName = "coletanea.db";
                }

                if (string.IsNullOrEmpty(resolvedName))
                {
                    // Detecta pela tabela collections do arquivo .db enviado
                    IntPtr pTmp = SqliteNative.AllocUtf8(tmpInc);
                    IntPtr dbTmp = IntPtr.Zero;
                    try
                    {
                        if (SqliteNative.sqlite3_open_v2(pTmp, out dbTmp, SqliteNative.SQLITE_OPEN_READONLY, IntPtr.Zero) == SqliteNative.SQLITE_OK)
                        {
                            IntPtr stS = Prepare(dbTmp, "SELECT slug, is_primary FROM collections LIMIT 1");
                            try
                            {
                                if (SqliteNative.sqlite3_step(stS) == SqliteNative.SQLITE_ROW)
                                {
                                    string slug = SqliteNative.ReadUtf8Column(stS, 0).ToLowerInvariant();
                                    int isPri = SqliteNative.sqlite3_column_int(stS, 1);
                                    if (isPri == 1 || slug.Contains("coletanea-2027")) resolvedName = "coletanea.db";
                                    else if (slug.Contains("sem-animacao")) resolvedName = "cias_sem_animacao.db";
                                    else if (slug.Contains("cias")) resolvedName = "cias_part1.db";
                                    else resolvedName = "user_1.db";
                                }
                            }
                            finally { SqliteNative.sqlite3_finalize(stS); }
                        }
                    }
                    finally
                    {
                        if (dbTmp != IntPtr.Zero) SqliteNative.sqlite3_close_v2(dbTmp);
                        Marshal.FreeHGlobal(pTmp);
                    }
                }
                if (string.IsNullOrEmpty(resolvedName)) resolvedName = "coletanea.db";

                string targetPath = Path.Combine(_dataDir, resolvedName);
                DbMergeSummary sum;
                lock (_dbSync)
                {
                    sum = MergeIncomingDatabaseIncremental(targetPath, tmpInc, removeDeletedOfficial, logger);
                }
                return new Dictionary<string, object> {
                    { "ok", sum.Ok },
                    { "error", sum.Error ?? "" },
                    { "targetFile", resolvedName },
                    { "added", sum.Added },
                    { "updated", sum.Updated },
                    { "removed", sum.Removed },
                    { "preserved", sum.Preserved },
                    { "unchanged", sum.Unchanged }
                };
            }
            catch (Exception ex)
            {
                return new Dictionary<string, object> { { "ok", false }, { "error", ex.Message } };
            }
            finally
            {
                try { if (File.Exists(tmpInc)) File.Delete(tmpInc); } catch { }
            }
        }
    }

    public static class PptxImporter
    {
        private const string NsP = "http://schemas.openxmlformats.org/presentationml/2006/main";
        private const string NsA = "http://schemas.openxmlformats.org/drawingml/2006/main";
        private const string NsR = "http://schemas.openxmlformats.org/officeDocument/2006/relationships";
        private static readonly Regex LabelRegex = new Regex(@"^(BIS|\(?\d+\s*[Xx]\)?|\[[HMhm]{1,3}\]|H|M|CORO|FINAL:?|VAR[ÕO]ES|SERVAS|TODOS)$", RegexOptions.IgnoreCase);
        private static readonly Regex TitleNumRegex = new Regex(@"^0*(\d{1,4})\s*[–—\-]\s*(.+)$");
        private static readonly Regex LiturgicalLineRegex = new Regex(@"^(CORO|REFR[ÃA]O|FINAL|INSTRUMENTO|BIS|\(?\d+\s*[Xx]\)?|\[?[HM]{1,3}\]?|VAR[ÕO]ES|SERVAS|TODOS)\b", RegexOptions.IgnoreCase);

        private class RunInfo
        {
            public string Text;
            public string Color;
            public bool Bold;
            public bool Italic;
        }

        private class ParaInfo
        {
            public string Plain;
            public List<RunInfo> Runs = new List<RunInfo>();
        }

        private class ShapeInfo
        {
            public long X, Y, Cx, Cy;
            public long Y2 { get { return Y + Cy; } }
            public string Prst;
            public List<ParaInfo> Paras = new List<ParaInfo>();
            public List<ParaInfo> NonEmpty = new List<ParaInfo>();
            public string Joined;
        }

        private class ParaEntry
        {
            public ParaInfo Para;
            public double Yc;
            public double Tol;
        }

        private class ParsedSlideData
        {
            public string TitleFound;
            public string Role;
            public string Label;
            public string RawText;
            public string Html;
            public List<Dictionary<string, object>> Annotations = new List<Dictionary<string, object>>();
        }

        private static int ExtractSlideNumber(string entryName)
        {
            Match m = Regex.Match(entryName ?? "", @"slide(\d+)\.xml$", RegexOptions.IgnoreCase);
            return m.Success ? int.Parse(m.Groups[1].Value) : 0;
        }

        private static string EscapeXmlText(string s)
        {
            return (s ?? "").Replace("&", "&amp;").Replace("<", "&lt;").Replace(">", "&gt;");
        }

        private static string FormatRunHtml(RunInfo r)
        {
            string esc = EscapeXmlText(r.Text);
            if (r.Color == "FFFF66" || r.Color == "FFFF00" || r.Color == "FDE910")
            {
                string tag = "<font color=\"yellow\">" + esc + "</font>";
                if (r.Italic) tag = "<i>" + tag + "</i>";
                if (r.Bold) tag = "<b>" + tag + "</b>";
                return tag;
            }
            if (r.Color == "00FF00" || r.Color == "33FF33")
                return "<i><font color=\"#00ff00\">" + esc + "</font></i>";
            if (r.Italic && r.Bold) return "<b><i>" + esc + "</i></b>";
            if (r.Italic) return "<i>" + esc + "</i>";
            if (r.Bold) return "<b>" + esc + "</b>";
            return esc;
        }

        private static void CanonicalAnnotation(string rawLbl, out string kind, out string cleanLbl)
        {
            string up = Regex.Replace((rawLbl ?? "").ToUpperInvariant(), @"[()\s]+", "");
            if (up == "BIS") { kind = "bis"; cleanLbl = "BIS"; return; }
            Match m = Regex.Match(up, @"^(\d+)X$");
            if (m.Success) { kind = m.Groups[1].Value + "x"; cleanLbl = m.Groups[1].Value + "X"; return; }
            string origUp = (rawLbl ?? "").ToUpperInvariant();
            if (origUp.Contains("[H]")) { kind = "h"; cleanLbl = "[H]"; return; }
            if (origUp.Contains("[M]")) { kind = "m"; cleanLbl = "[M]"; return; }
            kind = "custom";
            cleanLbl = string.IsNullOrEmpty(rawLbl) ? "BIS" : rawLbl.Trim();
        }

        private static string BuildSlideHtml(List<string> linesHtml, List<Dictionary<string, object>> anns)
        {
            if (linesHtml.Count == 0) return "<div class=\"verse-container\"><div class=\"verse-text\"></div></div>";
            if (anns == null || anns.Count == 0)
                return "<div class=\"verse-container\"><div class=\"verse-text\">" + string.Join("<br>", linesHtml.ToArray()) + "</div></div>";

            int n = linesHtml.Count;
            StringBuilder sb = new StringBuilder();
            int idx = 0;
            for (int i = 0; i < anns.Count; i++)
            {
                Dictionary<string, object> ann = anns[i];
                int start = Math.Max(idx, Math.Min(n - 1, Convert.ToInt32(ann["lineStart"])));
                int end = Math.Max(start, Math.Min(n - 1, Convert.ToInt32(ann["lineEnd"])));
                if (start > idx)
                {
                    string before = string.Join("<br>", linesHtml.GetRange(idx, start - idx).ToArray());
                    if (!string.IsNullOrEmpty(before.Trim()))
                        sb.Append("<div class=\"lyric-plain-block\">").Append(before).Append("</div>");
                }
                string kind = Convert.ToString(ann["kind"]).ToLowerInvariant();
                string label = Convert.ToString(ann["label"]);
                bool isSmall = ann.ContainsKey("small") && Convert.ToBoolean(ann["small"]);
                string smallSuffix = isSmall ? "-small" : "";
                string inner = string.Join("<br>", linesHtml.GetRange(start, end - start + 1).ToArray());
                string safeLbl = EscapeXmlText(label).Replace("\"", "&quot;");

                if (kind == "h" || kind == "m" || kind == "custom")
                    sb.Append("<blockquote class=\"chave-custom chave-voice-").Append(kind).Append("\" data-rep=\"").Append(safeLbl).Append("\">").Append(inner).Append("</blockquote>");
                else if (kind == "bis")
                    sb.Append("<blockquote class=\"chave-bis").Append(smallSuffix).Append("\" data-rep=\"BIS\">").Append(inner).Append("</blockquote>");
                else if (Regex.IsMatch(kind, @"^[2-6]x$"))
                    sb.Append("<blockquote class=\"chaves-").Append(kind).Append(smallSuffix).Append("\" data-rep=\"").Append(kind.ToUpperInvariant()).Append("\">").Append(inner).Append("</blockquote>");
                else
                    sb.Append("<blockquote class=\"chave-custom\" data-rep=\"").Append(safeLbl).Append("\">").Append(inner).Append("</blockquote>");

                idx = end + 1;
            }
            if (idx < n)
            {
                string tail = string.Join("<br>", linesHtml.GetRange(idx, n - idx).ToArray());
                if (!string.IsNullOrEmpty(tail.Trim()))
                    sb.Append("<div class=\"lyric-plain-block\">").Append(tail).Append("</div>");
            }
            return "<div class=\"verse-container\"><div class=\"verse-text\">" + sb.ToString() + "</div></div>";
        }

        private static byte[] ReadEntryBytes(ZipArchiveEntry entry)
        {
            using (Stream s = entry.Open())
            using (MemoryStream ms = new MemoryStream())
            {
                s.CopyTo(ms);
                return ms.ToArray();
            }
        }

        private static ParsedSlideData ParseSlideXml(byte[] xmlBytes)
        {
            XmlDocument doc = new XmlDocument();
            using (MemoryStream ms = new MemoryStream(xmlBytes)) doc.Load(ms);
            XmlNamespaceManager nsm = new XmlNamespaceManager(doc.NameTable);
            nsm.AddNamespace("p", NsP);
            nsm.AddNamespace("a", NsA);

            List<ShapeInfo> shapes = new List<ShapeInfo>();
            XmlNodeList spNodes = doc.SelectNodes("//p:sp", nsm);
            if (spNodes != null)
            {
                foreach (XmlNode sp in spNodes)
                {
                    ShapeInfo si = new ShapeInfo();
                    XmlNode off = sp.SelectSingleNode(".//a:xfrm/a:off", nsm);
                    XmlNode ext = sp.SelectSingleNode(".//a:xfrm/a:ext", nsm);
                    if (off != null && off.Attributes["x"] != null) long.TryParse(off.Attributes["x"].Value, out si.X);
                    if (off != null && off.Attributes["y"] != null) long.TryParse(off.Attributes["y"].Value, out si.Y);
                    if (ext != null && ext.Attributes["cx"] != null) long.TryParse(ext.Attributes["cx"].Value, out si.Cx);
                    if (ext != null && ext.Attributes["cy"] != null) long.TryParse(ext.Attributes["cy"].Value, out si.Cy);
                    XmlNode pg = sp.SelectSingleNode(".//a:prstGeom", nsm);
                    if (pg != null && pg.Attributes["prst"] != null) si.Prst = pg.Attributes["prst"].Value;
                    else if (sp.SelectSingleNode(".//a:custGeom", nsm) != null) si.Prst = "custGeom";
                    else si.Prst = "";

                    XmlNodeList pNodes = sp.SelectNodes(".//a:p", nsm);
                    if (pNodes != null)
                    {
                        foreach (XmlNode p in pNodes)
                        {
                            ParaInfo pi = new ParaInfo();
                            StringBuilder rawLine = new StringBuilder();
                            XmlNodeList rNodes = p.SelectNodes("./a:r", nsm);
                            if (rNodes != null)
                            {
                                foreach (XmlNode r in rNodes)
                                {
                                    XmlNode tNode = r.SelectSingleNode("a:t", nsm);
                                    string txt = tNode != null ? (tNode.InnerText ?? "") : "";
                                    if (string.IsNullOrEmpty(txt)) continue;
                                    RunInfo ri = new RunInfo { Text = txt, Color = "" };
                                    XmlNode rPr = r.SelectSingleNode("a:rPr", nsm);
                                    if (rPr != null)
                                    {
                                        ri.Italic = rPr.Attributes["i"] != null && rPr.Attributes["i"].Value == "1";
                                        ri.Bold = rPr.Attributes["b"] != null && rPr.Attributes["b"].Value == "1";
                                        XmlNode sf = rPr.SelectSingleNode(".//a:srgbClr", nsm);
                                        if (sf != null && sf.Attributes["val"] != null)
                                            ri.Color = sf.Attributes["val"].Value.ToUpperInvariant();
                                    }
                                    pi.Runs.Add(ri);
                                    rawLine.Append(txt);
                                }
                            }
                            pi.Plain = rawLine.ToString().Trim();
                            si.Paras.Add(pi);
                            if (!string.IsNullOrEmpty(pi.Plain)) si.NonEmpty.Add(pi);
                        }
                    }
                    List<string> jParts = new List<string>();
                    foreach (ParaInfo p in si.NonEmpty) jParts.Add(p.Plain);
                    si.Joined = string.Join(" ", jParts.ToArray()).Trim();
                    shapes.Add(si);
                }
            }

            ParsedSlideData res = new ParsedSlideData { Role = "verse", Label = "", RawText = "", Html = "" };
            List<ShapeInfo> braces = new List<ShapeInfo>();
            List<ShapeInfo> repLabels = new List<ShapeInfo>();
            List<ShapeInfo> candidates = new List<ShapeInfo>();

            foreach (ShapeInfo sh in shapes)
            {
                if (Regex.IsMatch(sh.Joined ?? "", @"^[ÍI]NDICE$", RegexOptions.IgnoreCase) && (sh.Y > 5000000 || sh.X > 8500000 || sh.Cx < 3000000)) continue;
                if ((sh.Prst == "rightBrace" || sh.Prst == "custGeom") && string.IsNullOrEmpty(sh.Joined))
                {
                    braces.Add(sh);
                    continue;
                }
                if (sh.NonEmpty.Count == 1 && LabelRegex.IsMatch(sh.Joined) && sh.Cx < 3500000)
                {
                    repLabels.Add(sh);
                    continue;
                }
                if (sh.NonEmpty.Count > 0) candidates.Add(sh);
            }

            List<ShapeInfo> lyricShapes = new List<ShapeInfo>();
            foreach (ShapeInfo sh in candidates)
            {
                bool isGoldOrYellow = false;
                foreach (ParaInfo pi in sh.NonEmpty)
                {
                    foreach (RunInfo r in pi.Runs)
                    {
                        if (r.Color == "DCCC67" || r.Color == "DCCD74" || r.Color == "FFFF00" || r.Color == "FFFF66" || r.Color == "FFC000")
                        { isGoldOrYellow = true; break; }
                    }
                    if (isGoldOrYellow) break;
                }

                if (sh.NonEmpty.Count <= 2 && TitleNumRegex.IsMatch(sh.Joined))
                {
                    if (isGoldOrYellow || sh.Y < 1150000 || sh.Y > 5500000)
                    {
                        res.TitleFound = sh.Joined;
                        continue;
                    }
                }

                // Caixa separada de título não numerado no topo (ex: Louvores Avulsos) ou rodapé dourado
                if (candidates.Count >= 2 && sh.NonEmpty.Count <= 2 && !LiturgicalLineRegex.IsMatch(sh.Joined))
                {
                    bool isTopHeader = (sh.Y < 1150000 && sh.Cy < 1600000);
                    bool isBottomGoldHeader = (sh.Y > 5500000 && sh.Cy < 1300000 && isGoldOrYellow);
                    if (isTopHeader || isBottomGoldHeader)
                    {
                        if (string.IsNullOrEmpty(res.TitleFound)) res.TitleFound = sh.Joined;
                        continue;
                    }
                }

                lyricShapes.Add(sh);
            }

            if (lyricShapes.Count == 0) return res;
            lyricShapes.Sort(delegate(ShapeInfo a, ShapeInfo b)
            {
                int cmp = a.Y.CompareTo(b.Y);
                return cmp != 0 ? cmp : a.X.CompareTo(b.X);
            });

            List<ParaEntry> entries = new List<ParaEntry>();
            foreach (ShapeInfo sh in lyricShapes)
            {
                int cnt = Math.Max(1, sh.Paras.Count);
                double step = sh.Cy > 0 ? ((double)sh.Cy / cnt) : 500000.0;
                for (int pi = 0; pi < sh.Paras.Count; pi++)
                {
                    double y1 = sh.Y + pi * step;
                    double y2 = sh.Y + (pi + 1) * step;
                    entries.Add(new ParaEntry { Para = sh.Paras[pi], Yc = (y1 + y2) / 2.0, Tol = (y2 - y1) * 0.18 });
                }
            }

            if (string.IsNullOrEmpty(res.TitleFound))
            {
                for (int i = 0; i < entries.Count; i++)
                {
                    if (string.IsNullOrEmpty(entries[i].Para.Plain)) continue;
                    bool isGold = false;
                    foreach (RunInfo r in entries[i].Para.Runs)
                        if (r.Color == "DCCC67" || r.Color == "DCCD74") { isGold = true; break; }
                    if (isGold && TitleNumRegex.IsMatch(entries[i].Para.Plain))
                    {
                        res.TitleFound = entries[i].Para.Plain;
                        entries.RemoveAt(i);
                    }
                    break;
                }
            }

            while (entries.Count > 0 && string.IsNullOrEmpty(entries[0].Para.Plain)) entries.RemoveAt(0);
            while (entries.Count > 0 && string.IsNullOrEmpty(entries[entries.Count - 1].Para.Plain)) entries.RemoveAt(entries.Count - 1);

            braces.Sort(delegate(ShapeInfo a, ShapeInfo b) { return a.Y.CompareTo(b.Y); });
            HashSet<int> usedLbl = new HashSet<int>();
            List<Dictionary<string, object>> paired = new List<Dictionary<string, object>>();

            foreach (ShapeInfo br in braces)
            {
                double bYc = (br.Y + br.Y2) / 2.0;
                int bestIdx = -1;
                double bestDist = double.MaxValue;
                for (int li = 0; li < repLabels.Count; li++)
                {
                    if (usedLbl.Contains(li)) continue;
                    double lYc = (repLabels[li].Y + repLabels[li].Y2) / 2.0;
                    double dist = Math.Abs(lYc - bYc);
                    if (dist < bestDist) { bestDist = dist; bestIdx = li; }
                }
                string lblTxt = "BIS";
                if (bestIdx >= 0 && bestDist < 1800000.0)
                {
                    usedLbl.Add(bestIdx);
                    lblTxt = repLabels[bestIdx].Joined;
                }

                List<int> matched = new List<int>();
                int neIdx = 0;
                foreach (ParaEntry pe in entries)
                {
                    if (string.IsNullOrEmpty(pe.Para.Plain)) continue;
                    if ((br.Y - pe.Tol) <= pe.Yc && pe.Yc <= (br.Y2 + pe.Tol))
                        matched.Add(neIdx);
                    neIdx++;
                }
                if (matched.Count > 0)
                {
                    string kind, cleanLbl;
                    CanonicalAnnotation(lblTxt, out kind, out cleanLbl);
                    int ls = matched[0];
                    int le = matched[matched.Count - 1];
                    paired.Add(new Dictionary<string, object>
                    {
                        { "kind", kind }, { "label", cleanLbl },
                        { "lineStart", ls }, { "lineEnd", le },
                        { "small", (le - ls + 1) <= 2 }
                    });
                }
            }

            List<string> linesRaw = new List<string>();
            List<string> linesHtml = new List<string>();
            foreach (ParaEntry pe in entries)
            {
                if (string.IsNullOrEmpty(pe.Para.Plain)) continue;
                linesRaw.Add(pe.Para.Plain);
                StringBuilder rh = new StringBuilder();
                foreach (RunInfo r in pe.Para.Runs) rh.Append(FormatRunHtml(r));
                string rStr = rh.ToString().Trim();
                linesHtml.Add(string.IsNullOrEmpty(rStr) ? EscapeXmlText(pe.Para.Plain) : rStr);
            }

            if (linesRaw.Count > 0)
            {
                string fUp = linesRaw[0].ToUpperInvariant();
                if (fUp.StartsWith("CORO") || fUp.StartsWith("REFRÃO")) { res.Role = "chorus"; res.Label = "CORO"; }
                else if (fUp.StartsWith("FINAL")) { res.Role = "final"; res.Label = "FINAL"; }
                else if (fUp.StartsWith("INSTRUMENTO")) { res.Role = "instrumental"; res.Label = "INSTRUMENTOS"; }
                else
                {
                    foreach (string ln in linesRaw)
                    {
                        if (ln.ToUpperInvariant().StartsWith("FINAL:")) { res.Role = "final"; res.Label = "FINAL"; break; }
                    }
                }
            }

            paired.Sort(delegate(Dictionary<string, object> a, Dictionary<string, object> b)
            {
                return Convert.ToInt32(a["lineStart"]).CompareTo(Convert.ToInt32(b["lineStart"]));
            });
            int lastEnd = -1;
            foreach (Dictionary<string, object> ann in paired)
            {
                int ls = Convert.ToInt32(ann["lineStart"]);
                if (ls <= lastEnd) continue;
                res.Annotations.Add(ann);
                lastEnd = Convert.ToInt32(ann["lineEnd"]);
            }

            res.RawText = string.Join("\n", linesRaw.ToArray());
            res.Html = BuildSlideHtml(linesHtml, res.Annotations);
            return res;
        }

        private class StartSlideInfo
        {
            public int SlideNum;
            public string NumberStr;
            public string LinkTitle;
        }

        private class RichAnimSpec
        {
            public string ClassName;
            public int DelayMs;
            public int DurMs;
            public double DxPct;
            public double DyPct;
        }

        private class RichThemeContext
        {
            public double Sw = 12192000.0;
            public double Sh = 6858000.0;
            public double PtTo1080 = 2.0;
            public Dictionary<string, ZipArchiveEntry> EntryMap = new Dictionary<string, ZipArchiveEntry>(StringComparer.OrdinalIgnoreCase);
            public Dictionary<string, string> ThemeColors = new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase);
            public Dictionary<string, string> ClrMap = new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase);
            public Dictionary<string, string> PathToAssetHash = new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase);
            public Dictionary<string, PptxMediaAsset> Assets = new Dictionary<string, PptxMediaAsset>(StringComparer.OrdinalIgnoreCase);
        }

        private static string ComputeSha1Hex(byte[] bytes)
        {
            using (SHA1 sha = SHA1.Create())
            {
                byte[] h = sha.ComputeHash(bytes);
                StringBuilder sb = new StringBuilder(h.Length * 2);
                for (int i = 0; i < h.Length; i++) sb.Append(h[i].ToString("x2"));
                return sb.ToString();
            }
        }

        private static string NormalizeZipTarget(string baseDir, string target)
        {
            string combined = string.IsNullOrEmpty(baseDir) ? target : (baseDir.TrimEnd('/') + "/" + target);
            string[] segs = combined.Replace('\\', '/').Split('/');
            List<string> stack = new List<string>();
            for (int i = 0; i < segs.Length; i++)
            {
                string s = segs[i];
                if (string.IsNullOrEmpty(s) || s == ".") continue;
                if (s == "..") { if (stack.Count > 0) stack.RemoveAt(stack.Count - 1); }
                else stack.Add(s);
            }
            return string.Join("/", stack.ToArray());
        }

        private static string ZipEntryDir(string entryPath)
        {
            int idx = (entryPath ?? "").LastIndexOf('/');
            return idx > 0 ? entryPath.Substring(0, idx) : "";
        }

        private static string RelsPathFor(string partPath)
        {
            string dir = ZipEntryDir(partPath);
            string name = partPath.Substring(dir.Length).TrimStart('/');
            return (string.IsNullOrEmpty(dir) ? "_rels/" : (dir + "/_rels/")) + name + ".rels";
        }

        private static Dictionary<string, string> ReadRelsTargets(RichThemeContext ctx, string partPath)
        {
            Dictionary<string, string> map = new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase);
            string rp = RelsPathFor(partPath);
            ZipArchiveEntry e;
            if (!ctx.EntryMap.TryGetValue(rp, out e)) return map;
            try
            {
                XmlDocument rDoc = new XmlDocument();
                using (MemoryStream ms = new MemoryStream(ReadEntryBytes(e))) rDoc.Load(ms);
                if (rDoc.DocumentElement != null)
                {
                    foreach (XmlNode n in rDoc.DocumentElement.ChildNodes)
                    {
                        if (n.Attributes != null && n.Attributes["Id"] != null && n.Attributes["Target"] != null)
                        {
                            string tp = NormalizeZipTarget(ZipEntryDir(partPath), n.Attributes["Target"].Value);
                            map[n.Attributes["Id"].Value] = tp;
                        }
                    }
                }
            }
            catch { }
            return map;
        }

        private static PptxMediaAsset OptimizeRichImageBytes(string zipPath, byte[] rawBytes)
        {
            string ext = Path.GetExtension(zipPath ?? "").ToLowerInvariant();
            if (rawBytes == null || rawBytes.Length == 0) return null;
            if (ext == ".gif")
                return new PptxMediaAsset { MimeType = "image/gif", Ext = ".gif", Data = rawBytes };
            if (ext == ".svg")
                return new PptxMediaAsset { MimeType = "image/svg+xml", Ext = ".svg", Data = rawBytes };

            try
            {
                using (MemoryStream ms = new MemoryStream(rawBytes))
                {
                    if (ext == ".emf" || ext == ".wmf")
                    {
                        using (Metafile mf = new Metafile(ms))
                        {
                            int w = Math.Max(16, Math.Min(1280, mf.Width));
                            int h = Math.Max(16, Math.Min(720, mf.Height));
                            using (Bitmap bmp = new Bitmap(w, h, PixelFormat.Format32bppArgb))
                            using (Graphics g = Graphics.FromImage(bmp))
                            {
                                g.Clear(Color.Transparent);
                                g.InterpolationMode = InterpolationMode.HighQualityBicubic;
                                g.DrawImage(mf, 0, 0, w, h);
                                using (MemoryStream outMs = new MemoryStream())
                                {
                                    bmp.Save(outMs, ImageFormat.Png);
                                    return new PptxMediaAsset { MimeType = "image/png", Ext = ".png", Data = outMs.ToArray() };
                                }
                            }
                        }
                    }

                    using (Image img = Image.FromStream(ms, false, false))
                    {
                        int nw = img.Width;
                        int nh = img.Height;
                        if (nw > 1280 || nh > 720)
                        {
                            double ratio = Math.Min(1280.0 / Math.Max(1, nw), 720.0 / Math.Max(1, nh));
                            nw = Math.Max(1, (int)Math.Round(nw * ratio));
                            nh = Math.Max(1, (int)Math.Round(nh * ratio));
                        }
                        else if (rawBytes.Length <= 220 * 1024 && (ext == ".png" || ext == ".jpg" || ext == ".jpeg"))
                        {
                            string mime = (ext == ".png") ? "image/png" : "image/jpeg";
                            string normExt = (ext == ".png") ? ".png" : ".jpg";
                            return new PptxMediaAsset { MimeType = mime, Ext = normExt, Data = rawBytes };
                        }

                        bool isJpg = (ext == ".jpg" || ext == ".jpeg");
                        using (Bitmap bmp = new Bitmap(nw, nh, isJpg ? PixelFormat.Format24bppRgb : PixelFormat.Format32bppArgb))
                        using (Graphics g = Graphics.FromImage(bmp))
                        {
                            if (!isJpg) g.Clear(Color.Transparent);
                            g.InterpolationMode = InterpolationMode.HighQualityBicubic;
                            g.DrawImage(img, 0, 0, nw, nh);
                            using (MemoryStream outMs = new MemoryStream())
                            {
                                if (isJpg)
                                    bmp.Save(outMs, ImageFormat.Jpeg);
                                else
                                    bmp.Save(outMs, ImageFormat.Png);
                                return new PptxMediaAsset
                                {
                                    MimeType = isJpg ? "image/jpeg" : "image/png",
                                    Ext = isJpg ? ".jpg" : ".png",
                                    Data = outMs.ToArray()
                                };
                            }
                        }
                    }
                }
            }
            catch
            {
                string fallbackMime = (ext == ".jpg" || ext == ".jpeg") ? "image/jpeg" : "image/png";
                return new PptxMediaAsset { MimeType = fallbackMime, Ext = string.IsNullOrEmpty(ext) ? ".png" : ext, Data = rawBytes };
            }
        }

        private static string RegisterRichMedia(RichThemeContext ctx, string zipMediaPath)
        {
            if (string.IsNullOrEmpty(zipMediaPath)) return null;
            string existingHash;
            if (ctx.PathToAssetHash.TryGetValue(zipMediaPath, out existingHash)) return existingHash;
            ZipArchiveEntry e;
            if (!ctx.EntryMap.TryGetValue(zipMediaPath, out e)) return null;
            PptxMediaAsset asset = OptimizeRichImageBytes(zipMediaPath, ReadEntryBytes(e));
            if (asset == null || asset.Data == null || asset.Data.Length == 0) return null;
            string hash = ComputeSha1Hex(asset.Data);
            ctx.PathToAssetHash[zipMediaPath] = hash;
            if (!ctx.Assets.ContainsKey(hash)) ctx.Assets[hash] = asset;
            return hash;
        }

        private static string ResolveColorHex(RichThemeContext ctx, XmlNode colorParent, XmlNamespaceManager nsm)
        {
            if (colorParent == null) return "";
            XmlNode srgb = colorParent.SelectSingleNode("a:srgbClr", nsm);
            if (srgb != null && srgb.Attributes != null && srgb.Attributes["val"] != null)
                return "#" + srgb.Attributes["val"].Value.ToLowerInvariant();
            XmlNode sysClr = colorParent.SelectSingleNode("a:sysClr", nsm);
            if (sysClr != null && sysClr.Attributes != null && sysClr.Attributes["lastClr"] != null)
                return "#" + sysClr.Attributes["lastClr"].Value.ToLowerInvariant();
            XmlNode sch = colorParent.SelectSingleNode("a:schemeClr", nsm);
            if (sch != null && sch.Attributes != null && sch.Attributes["val"] != null)
            {
                string k = sch.Attributes["val"].Value;
                string mapped;
                if (ctx.ClrMap.TryGetValue(k, out mapped)) k = mapped;
                string hex;
                if (ctx.ThemeColors.TryGetValue(k, out hex)) return hex;
            }
            return "";
        }

        private static string ParseFillCss(RichThemeContext ctx, XmlNode container, string partPath, XmlNamespaceManager nsm)
        {
            if (container == null) return "";
            XmlNode solid = container.SelectSingleNode("a:solidFill", nsm);
            if (solid != null)
            {
                string hx = ResolveColorHex(ctx, solid, nsm);
                if (!string.IsNullOrEmpty(hx)) return "background-color:" + hx + ";";
            }
            XmlNode grad = container.SelectSingleNode("a:gradFill", nsm);
            if (grad != null)
            {
                XmlNodeList gss = grad.SelectNodes("a:gsLst/a:gs", nsm);
                List<string> stops = new List<string>();
                if (gss != null)
                {
                    foreach (XmlNode gs in gss)
                    {
                        string hx = ResolveColorHex(ctx, gs, nsm);
                        if (string.IsNullOrEmpty(hx)) continue;
                        double pos = 0;
                        if (gs.Attributes != null && gs.Attributes["pos"] != null)
                        {
                            double pVal;
                            if (double.TryParse(gs.Attributes["pos"].Value, out pVal)) pos = pVal / 1000.0;
                        }
                        stops.Add(hx + " " + pos.ToString("0.0", System.Globalization.CultureInfo.InvariantCulture) + "%");
                    }
                }
                if (stops.Count >= 2)
                {
                    int deg = 180;
                    XmlNode lin = grad.SelectSingleNode("a:lin", nsm);
                    if (lin != null && lin.Attributes != null && lin.Attributes["ang"] != null)
                    {
                        double a;
                        if (double.TryParse(lin.Attributes["ang"].Value, out a))
                            deg = ((int)Math.Round(a / 60000.0) + 90) % 360;
                    }
                    return "background:linear-gradient(" + deg + "deg, " + string.Join(", ", stops.ToArray()) + ");";
                }
                if (stops.Count == 1)
                    return "background-color:" + stops[0].Split(' ')[0] + ";";
            }
            XmlNode blipFill = container.SelectSingleNode("a:blipFill", nsm);
            if (blipFill != null && !string.IsNullOrEmpty(partPath))
            {
                XmlNode blip = blipFill.SelectSingleNode("a:blip", nsm);
                if (blip != null && blip.Attributes != null)
                {
                    XmlAttribute rIdAttr = blip.Attributes["r:embed"] ?? blip.Attributes["embed", NsR];
                    if (rIdAttr != null)
                    {
                        Dictionary<string, string> rels = ReadRelsTargets(ctx, partPath);
                        string tgt;
                        if (rels.TryGetValue(rIdAttr.Value, out tgt))
                        {
                            string hash = RegisterRichMedia(ctx, tgt);
                            if (!string.IsNullOrEmpty(hash))
                                return "background-image:url('/api/db/asset?hash=" + hash + "');background-size:100% 100%;background-repeat:no-repeat;";
                        }
                    }
                }
            }
            return "";
        }

        private static void InitRichTheme(RichThemeContext ctx, ZipArchive zip)
        {
            foreach (ZipArchiveEntry e in zip.Entries)
                ctx.EntryMap[e.FullName.Replace('\\', '/')] = e;

            ZipArchiveEntry prsEntry;
            if (ctx.EntryMap.TryGetValue("ppt/presentation.xml", out prsEntry))
            {
                try
                {
                    XmlDocument pDoc = new XmlDocument();
                    using (MemoryStream ms = new MemoryStream(ReadEntryBytes(prsEntry))) pDoc.Load(ms);
                    XmlNamespaceManager nsm = new XmlNamespaceManager(pDoc.NameTable);
                    nsm.AddNamespace("p", NsP); nsm.AddNamespace("a", NsA);
                    XmlNode sz = pDoc.SelectSingleNode("//p:sldSz", nsm);
                    if (sz != null && sz.Attributes != null)
                    {
                        double w, h;
                        if (sz.Attributes["cx"] != null && double.TryParse(sz.Attributes["cx"].Value, out w) && w > 0) ctx.Sw = w;
                        if (sz.Attributes["cy"] != null && double.TryParse(sz.Attributes["cy"].Value, out h) && h > 0) ctx.Sh = h;
                    }
                }
                catch { }
            }
            ctx.PtTo1080 = 1080.0 / Math.Max(1.0, ctx.Sh / 12700.0);

            ZipArchiveEntry thEntry;
            if (ctx.EntryMap.TryGetValue("ppt/theme/theme1.xml", out thEntry))
            {
                try
                {
                    XmlDocument tDoc = new XmlDocument();
                    using (MemoryStream ms = new MemoryStream(ReadEntryBytes(thEntry))) tDoc.Load(ms);
                    XmlNamespaceManager nsm = new XmlNamespaceManager(tDoc.NameTable);
                    nsm.AddNamespace("a", NsA);
                    XmlNode cs = tDoc.SelectSingleNode("//a:clrScheme", nsm);
                    if (cs != null)
                    {
                        foreach (XmlNode ch in cs.ChildNodes)
                        {
                            if (ch.NodeType != XmlNodeType.Element) continue;
                            XmlNode srgb = ch.SelectSingleNode("a:srgbClr", nsm);
                            XmlNode sys = ch.SelectSingleNode("a:sysClr", nsm);
                            if (srgb != null && srgb.Attributes["val"] != null)
                                ctx.ThemeColors[ch.LocalName] = "#" + srgb.Attributes["val"].Value.ToLowerInvariant();
                            else if (sys != null && sys.Attributes["lastClr"] != null)
                                ctx.ThemeColors[ch.LocalName] = "#" + sys.Attributes["lastClr"].Value.ToLowerInvariant();
                        }
                    }
                }
                catch { }
            }

            ZipArchiveEntry mEntry;
            if (ctx.EntryMap.TryGetValue("ppt/slideMasters/slideMaster1.xml", out mEntry))
            {
                try
                {
                    XmlDocument mDoc = new XmlDocument();
                    using (MemoryStream ms = new MemoryStream(ReadEntryBytes(mEntry))) mDoc.Load(ms);
                    XmlNamespaceManager nsm = new XmlNamespaceManager(mDoc.NameTable);
                    nsm.AddNamespace("p", NsP);
                    XmlNode cm = mDoc.SelectSingleNode("//p:clrMap", nsm);
                    if (cm != null && cm.Attributes != null)
                    {
                        foreach (XmlAttribute at in cm.Attributes)
                            ctx.ClrMap[at.LocalName] = at.Value;
                    }
                }
                catch { }
            }
        }

        private static Dictionary<string, RichAnimSpec> ExtractRichTimingMap(XmlDocument doc, XmlNamespaceManager nsm)
        {
            Dictionary<string, RichAnimSpec> map = new Dictionary<string, RichAnimSpec>(StringComparer.OrdinalIgnoreCase);
            XmlNode timing = doc.SelectSingleNode("//p:timing", nsm);
            if (timing == null) return map;

            XmlNodeList pars = timing.SelectNodes(".//p:par/p:cTn", nsm);
            if (pars == null) return map;
            int effOrder = 0;
            foreach (XmlNode ctn in pars)
            {
                if (ctn.Attributes == null || ctn.Attributes["nodeType"] == null) continue;
                string nt = ctn.Attributes["nodeType"].Value;
                if (nt != "clickEffect" && nt != "withEffect" && nt != "afterEffect") continue;

                XmlNodeList spTgts = ctn.SelectNodes(".//p:spTgt", nsm);
                if (spTgts == null || spTgts.Count == 0) continue;

                string presetClass = ctn.Attributes["presetClass"] != null ? ctn.Attributes["presetClass"].Value : "entr";
                string prId = ctn.Attributes["presetID"] != null ? ctn.Attributes["presetID"].Value : "";
                string prSub = ctn.Attributes["presetSubtype"] != null ? ctn.Attributes["presetSubtype"].Value : "";

                int delayMs = effOrder * 260;
                int delayRaw;
                if (ctn.Attributes["delay"] != null && int.TryParse(ctn.Attributes["delay"].Value, out delayRaw) && delayRaw > 0 && delayRaw < 15000)
                    delayMs = Math.Max(delayMs, delayRaw);
                if (delayMs > 4500) delayMs = 4500;

                int durMs = 600;
                XmlNode durEl = ctn.SelectSingleNode(".//p:cBhvr/p:cTn[@dur]", nsm);
                int durRaw;
                if (durEl != null && durEl.Attributes["dur"] != null && int.TryParse(durEl.Attributes["dur"].Value, out durRaw) && durRaw >= 150 && durRaw <= 6000)
                    durMs = durRaw;

                string cls = (presetClass == "exit") ? "icm-anim-fadeOut" : "icm-anim-fadeIn";
                double dxPct = 0.0, dyPct = 0.0;

                XmlNode motionEl = ctn.SelectSingleNode(".//p:animMotion", nsm);
                if (motionEl != null && motionEl.Attributes["path"] != null)
                {
                    MatchCollection nums = Regex.Matches(motionEl.Attributes["path"].Value, @"-?(?:\d+\.\d+|\.\d+|\d+)(?:[eE][+-]?\d+)?");
                    if (nums.Count >= 4)
                    {
                        double x0, y0, x1, y1;
                        if (double.TryParse(nums[0].Value, System.Globalization.NumberStyles.Float, System.Globalization.CultureInfo.InvariantCulture, out x0) &&
                            double.TryParse(nums[1].Value, System.Globalization.NumberStyles.Float, System.Globalization.CultureInfo.InvariantCulture, out y0) &&
                            double.TryParse(nums[nums.Count - 2].Value, System.Globalization.NumberStyles.Float, System.Globalization.CultureInfo.InvariantCulture, out x1) &&
                            double.TryParse(nums[nums.Count - 1].Value, System.Globalization.NumberStyles.Float, System.Globalization.CultureInfo.InvariantCulture, out y1))
                        {
                            dxPct = (x1 - x0) * 100.0;
                            dyPct = (y1 - y0) * 100.0;
                            cls = "icm-anim-motion";
                        }
                    }
                }
                else if (ctn.SelectSingleNode(".//p:animRot", nsm) != null)
                {
                    cls = "icm-anim-spin";
                    if (durMs < 1200) durMs = 1500;
                }
                else if (ctn.SelectSingleNode(".//p:animScale", nsm) != null)
                {
                    cls = (presetClass == "emph") ? "icm-anim-pulse" : "icm-anim-zoomIn";
                }
                else if (prId == "22")
                {
                    if (prSub == "4") cls = "icm-anim-wipeUp";
                    else if (prSub == "1") cls = "icm-anim-wipeDown";
                    else if (prSub == "8") cls = "icm-anim-wipeLeft";
                    else cls = "icm-anim-wipeRight";
                }
                else if (prId == "2")
                {
                    if (prSub == "1") cls = "icm-anim-flyTop";
                    else if (prSub == "8") cls = "icm-anim-flyLeft";
                    else if (prSub == "2") cls = "icm-anim-flyRight";
                    else cls = "icm-anim-flyBottom";
                }
                else if (prId == "23") cls = "icm-anim-zoomIn";
                else if (presetClass == "emph") cls = "icm-anim-pulse";

                foreach (XmlNode tgt in spTgts)
                {
                    if (tgt.Attributes == null || tgt.Attributes["spid"] == null) continue;
                    string spid = tgt.Attributes["spid"].Value;
                    if (!map.ContainsKey(spid))
                        map[spid] = new RichAnimSpec { ClassName = cls, DelayMs = delayMs, DurMs = durMs, DxPct = dxPct, DyPct = dyPct };
                }
                effOrder++;
            }
            return map;
        }

        private static void CollectRichLayers(
            RichThemeContext ctx,
            XmlNode container,
            string slidePath,
            Dictionary<string, string> slideRels,
            Dictionary<string, RichAnimSpec> animMap,
            XmlNamespaceManager nsm,
            double tx, double ty, double sx, double sy,
            StringBuilder layersHtml,
            List<string> metaLines,
            ref string foundTitle)
        {
            if (container == null) return;
            foreach (XmlNode child in container.ChildNodes)
            {
                if (child.NodeType != XmlNodeType.Element) continue;
                string tag = child.LocalName;
                if (tag == "grpSp")
                {
                    XmlNode grpPr = child.SelectSingleNode("p:grpSpPr", nsm);
                    XmlNode xfrm = grpPr != null ? grpPr.SelectSingleNode("a:xfrm", nsm) : null;
                    if (xfrm == null)
                    {
                        CollectRichLayers(ctx, child, slidePath, slideRels, animMap, nsm, tx, ty, sx, sy, layersHtml, metaLines, ref foundTitle);
                        continue;
                    }
                    double gx = 0, gy = 0, gcx = 1, gcy = 1, cx0 = 0, cy0 = 0, ccx = 1, ccy = 1;
                    XmlNode off = xfrm.SelectSingleNode("a:off", nsm);
                    XmlNode ext = xfrm.SelectSingleNode("a:ext", nsm);
                    XmlNode chOff = xfrm.SelectSingleNode("a:chOff", nsm);
                    XmlNode chExt = xfrm.SelectSingleNode("a:chExt", nsm);
                    if (off != null && off.Attributes["x"] != null) double.TryParse(off.Attributes["x"].Value, out gx);
                    if (off != null && off.Attributes["y"] != null) double.TryParse(off.Attributes["y"].Value, out gy);
                    if (ext != null && ext.Attributes["cx"] != null) double.TryParse(ext.Attributes["cx"].Value, out gcx);
                    if (ext != null && ext.Attributes["cy"] != null) double.TryParse(ext.Attributes["cy"].Value, out gcy);
                    if (chOff != null && chOff.Attributes["x"] != null) double.TryParse(chOff.Attributes["x"].Value, out cx0);
                    if (chOff != null && chOff.Attributes["y"] != null) double.TryParse(chOff.Attributes["y"].Value, out cy0);
                    if (chExt != null && chExt.Attributes["cx"] != null) double.TryParse(chExt.Attributes["cx"].Value, out ccx); else ccx = gcx;
                    if (chExt != null && chExt.Attributes["cy"] != null) double.TryParse(chExt.Attributes["cy"].Value, out ccy); else ccy = gcy;
                    if (Math.Abs(ccx) < 1) ccx = 1;
                    if (Math.Abs(ccy) < 1) ccy = 1;
                    double nsx = sx * (gcx / ccx);
                    double nsy = sy * (gcy / ccy);
                    double ntx = tx + (gx - cx0 * (gcx / ccx)) * sx;
                    double nty = ty + (gy - cy0 * (gcy / ccy)) * sy;
                    CollectRichLayers(ctx, child, slidePath, slideRels, animMap, nsm, ntx, nty, nsx, nsy, layersHtml, metaLines, ref foundTitle);
                }
                else if (tag == "pic")
                {
                    XmlNode spPr = child.SelectSingleNode("p:spPr", nsm);
                    XmlNode xfrm = spPr != null ? spPr.SelectSingleNode("a:xfrm", nsm) : null;
                    if (xfrm == null) continue;
                    double x = 0, y = 0, cx = 0, cy = 0;
                    XmlNode off = xfrm.SelectSingleNode("a:off", nsm);
                    XmlNode ext = xfrm.SelectSingleNode("a:ext", nsm);
                    if (off != null && off.Attributes["x"] != null) double.TryParse(off.Attributes["x"].Value, out x);
                    if (off != null && off.Attributes["y"] != null) double.TryParse(off.Attributes["y"].Value, out y);
                    if (ext != null && ext.Attributes["cx"] != null) double.TryParse(ext.Attributes["cx"].Value, out cx);
                    if (ext != null && ext.Attributes["cy"] != null) double.TryParse(ext.Attributes["cy"].Value, out cy);
                    x = tx + x * sx; y = ty + y * sy; cx *= sx; cy *= sy;
                    if (cx <= 0 || cy <= 0) continue;

                    XmlNode blip = child.SelectSingleNode(".//p:blipFill/a:blip", nsm);
                    if (blip == null || blip.Attributes == null) continue;
                    XmlAttribute rIdAttr = blip.Attributes["r:embed"] ?? blip.Attributes["embed", NsR];
                    if (rIdAttr == null) continue;
                    string tgt;
                    if (!slideRels.TryGetValue(rIdAttr.Value, out tgt)) continue;
                    string hash = RegisterRichMedia(ctx, tgt);
                    if (string.IsNullOrEmpty(hash)) continue;

                    XmlNode cNvPr = child.SelectSingleNode(".//p:cNvPr", nsm);
                    string spid = (cNvPr != null && cNvPr.Attributes["id"] != null) ? cNvPr.Attributes["id"].Value : "";
                    RichAnimSpec anim;
                    animMap.TryGetValue(spid, out anim);

                    string inv = "";
                    System.Globalization.CultureInfo ci = System.Globalization.CultureInfo.InvariantCulture;
                    double lPct = (x / ctx.Sw) * 100.0;
                    double tPct = (y / ctx.Sh) * 100.0;
                    double wPct = (cx / ctx.Sw) * 100.0;
                    double hPct = (cy / ctx.Sh) * 100.0;
                    string cls = "rich-el rich-pic" + (anim != null ? (" " + anim.ClassName) : "");
                    string animCss = anim != null ? string.Format(ci, "--icm-delay:{0}ms;--icm-dur:{1}ms;--icm-dx:{2:0.0}px;--icm-dy:{3:0.0}px;", anim.DelayMs, anim.DurMs, anim.DxPct * 19.2, anim.DyPct * 10.8) : "";
                    inv = string.Format(ci, "position:absolute;left:{0:0.00}%;top:{1:0.00}%;width:{2:0.00}%;height:{3:0.00}%;{4}object-fit:fill;", lPct, tPct, wPct, hPct, animCss);
                    layersHtml.Append("<img class=\"").Append(cls).Append("\" data-spid=\"").Append(EscapeXmlText(spid)).Append("\" src=\"/api/db/asset?hash=").Append(hash).Append("\" style=\"").Append(inv).Append("\" alt=\"\">");
                }
                else if (tag == "sp")
                {
                    XmlNode spPr = child.SelectSingleNode("p:spPr", nsm);
                    XmlNode xfrm = spPr != null ? spPr.SelectSingleNode("a:xfrm", nsm) : null;
                    if (xfrm == null) continue;
                    double x = 0, y = 0, cx = 0, cy = 0;
                    XmlNode off = xfrm.SelectSingleNode("a:off", nsm);
                    XmlNode ext = xfrm.SelectSingleNode("a:ext", nsm);
                    if (off != null && off.Attributes["x"] != null) double.TryParse(off.Attributes["x"].Value, out x);
                    if (off != null && off.Attributes["y"] != null) double.TryParse(off.Attributes["y"].Value, out y);
                    if (ext != null && ext.Attributes["cx"] != null) double.TryParse(ext.Attributes["cx"].Value, out cx);
                    if (ext != null && ext.Attributes["cy"] != null) double.TryParse(ext.Attributes["cy"].Value, out cy);
                    x = tx + x * sx; y = ty + y * sy; cx *= sx; cy *= sy;
                    if (cx <= 0 || cy <= 0) continue;

                    string fullTxt = (child.InnerText ?? "").Trim();
                    if ((fullTxt.Equals("ÍNDICE", StringComparison.OrdinalIgnoreCase) || fullTxt.Equals("INDICE", StringComparison.OrdinalIgnoreCase)) &&
                        (y > ctx.Sh * 0.7 || x > ctx.Sw * 0.7 || cx < ctx.Sw * 0.25))
                        continue;

                    if (string.IsNullOrEmpty(foundTitle) && TitleNumRegex.IsMatch(fullTxt) && (y < ctx.Sh * 0.22 || fullTxt.Length <= 80))
                        foundTitle = Regex.Replace(fullTxt, @"\s+", " ").Trim();

                    string fillCss = ParseFillCss(ctx, spPr, slidePath, nsm);
                    XmlNode txBody = child.SelectSingleNode("p:txBody", nsm);
                    StringBuilder pHtml = new StringBuilder();
                    bool hasText = false;
                    if (txBody != null)
                    {
                        XmlNodeList pNodes = txBody.SelectNodes("a:p", nsm);
                        if (pNodes != null)
                        {
                            foreach (XmlNode p in pNodes)
                            {
                                string pPlain = Regex.Replace(p.InnerText ?? "", @"\s+", " ").Trim();
                                if (!string.IsNullOrEmpty(pPlain))
                                {
                                    hasText = true;
                                    if (Regex.IsMatch(pPlain, @"[A-Za-zÀ-ÿ0-9]")) metaLines.Add(pPlain);
                                }
                                StringBuilder rHtml = new StringBuilder();
                                XmlNodeList runs = p.SelectNodes("a:r", nsm);
                                if (runs != null)
                                {
                                    foreach (XmlNode r in runs)
                                    {
                                        XmlNode tNode = r.SelectSingleNode("a:t", nsm);
                                        string txt = tNode != null ? (tNode.InnerText ?? "") : "";
                                        if (string.IsNullOrEmpty(txt)) continue;
                                        double fontPt = 36.0;
                                        bool bold = false, italic = false;
                                        string colorHex = "#ffffff";
                                        XmlNode rPr = r.SelectSingleNode("a:rPr", nsm);
                                        if (rPr != null)
                                        {
                                            if (rPr.Attributes["b"] != null && rPr.Attributes["b"].Value == "1") bold = true;
                                            if (rPr.Attributes["i"] != null && rPr.Attributes["i"].Value == "1") italic = true;
                                            int szVal;
                                            if (rPr.Attributes["sz"] != null && int.TryParse(rPr.Attributes["sz"].Value, out szVal) && szVal > 0)
                                                fontPt = szVal / 100.0;
                                            string rc = ResolveColorHex(ctx, rPr, nsm);
                                            if (!string.IsNullOrEmpty(rc)) colorHex = rc;
                                        }
                                        double px1080 = Math.Max(14.0, fontPt * ctx.PtTo1080);
                                        rHtml.Append(string.Format(System.Globalization.CultureInfo.InvariantCulture,
                                            "<span style=\"font-size:{0:0.0}px;color:{1};{2}{3}\">{4}</span>",
                                            px1080, colorHex, bold ? "font-weight:bold;" : "", italic ? "font-style:italic;" : "", EscapeXmlText(txt)));
                                    }
                                }
                                pHtml.Append("<div style=\"width:100%;text-align:center;line-height:1.18;\">")
                                     .Append(rHtml.Length > 0 ? rHtml.ToString() : "&nbsp;")
                                     .Append("</div>");
                            }
                        }
                    }
                    if (!hasText && string.IsNullOrEmpty(fillCss)) continue;

                    XmlNode cNvPr = child.SelectSingleNode(".//p:cNvPr", nsm);
                    string spid = (cNvPr != null && cNvPr.Attributes["id"] != null) ? cNvPr.Attributes["id"].Value : "";
                    RichAnimSpec anim;
                    animMap.TryGetValue(spid, out anim);
                    System.Globalization.CultureInfo ci = System.Globalization.CultureInfo.InvariantCulture;
                    double lPct = (x / ctx.Sw) * 100.0;
                    double tPct = (y / ctx.Sh) * 100.0;
                    double wPct = (cx / ctx.Sw) * 100.0;
                    double hPct = (cy / ctx.Sh) * 100.0;
                    string animClsName = anim != null ? anim.ClassName : "";
                    if (hasText && animClsName == "icm-anim-fadeOut") animClsName = "icm-anim-fadeIn";
                    double dxPx = 0.0, dyPx = 0.0;
                    bool isLyric = hasText && (fullTxt.Length >= 12 || wPct >= 18.0);
                    if (anim != null && animClsName == "icm-anim-motion")
                    {
                        double endL = lPct + anim.DxPct;
                        double endT = tPct + anim.DyPct;
                        bool startsOnScreen = lPct >= -2.0 && lPct <= 96.0 && (lPct + wPct) <= 104.0 && tPct >= -2.0 && tPct <= 96.0 && (tPct + hPct) <= 104.0;
                        bool endsOffScreen = endL < 0.0 || (endL + wPct) > 100.5 || endT < 0.0 || (endT + hPct) > 100.5;
                        if (isLyric)
                        {
                            if (startsOnScreen && endsOffScreen)
                            {
                                wPct = Math.Min(97.0, Math.Max(2.0, wPct));
                                hPct = Math.Min(97.0, Math.Max(2.0, hPct));
                                lPct = Math.Max(1.5, Math.Min(98.5 - wPct, lPct));
                                tPct = Math.Max(1.2, Math.Min(98.5 - hPct, tPct));
                                animClsName = "icm-anim-fadeIn";
                            }
                            else
                            {
                                wPct = Math.Min(97.0, Math.Max(2.0, wPct));
                                hPct = Math.Min(97.0, Math.Max(2.0, hPct));
                                double safeEndL = Math.Max(1.5, Math.Min(98.5 - wPct, endL));
                                double safeEndT = Math.Max(1.2, Math.Min(98.5 - hPct, endT));
                                dxPx = (safeEndL - lPct) * 19.2;
                                dyPx = (safeEndT - tPct) * 10.8;
                            }
                        }
                        else
                        {
                            dxPx = Math.Max(-1720.0, Math.Min(1720.0, anim.DxPct * 19.2));
                            dyPx = Math.Max(-960.0, Math.Min(960.0, anim.DyPct * 10.8));
                        }
                    }
                    else if (hasText)
                    {
                        wPct = Math.Min(97.0, Math.Max(2.0, wPct));
                        hPct = Math.Min(97.0, Math.Max(2.0, hPct));
                        lPct = Math.Max(1.5, Math.Min(98.5 - wPct, lPct));
                        tPct = Math.Max(1.2, Math.Min(98.5 - hPct, tPct));
                    }
                    string cls = "rich-el rich-sp" + (!string.IsNullOrEmpty(animClsName) ? (" " + animClsName) : "");
                    string animCss = anim != null ? string.Format(ci, "--icm-delay:{0}ms;--icm-dur:{1}ms;--icm-dx:{2:0.0}px;--icm-dy:{3:0.0}px;", anim.DelayMs, anim.DurMs, dxPx, dyPx) : "";
                    string shCss = (hasText && string.IsNullOrEmpty(fillCss)) ? "text-shadow:0 3px 10px rgba(0,0,0,0.85),0 0 4px rgba(0,0,0,0.9);" : "";
                    layersHtml.Append(string.Format(ci,
                        "<div class=\"{0}\" data-spid=\"{1}\" style=\"position:absolute;left:{2:0.00}%;top:{3:0.00}%;width:{4:0.00}%;height:{5:0.00}%;{6}{7}display:flex;flex-direction:column;justify-content:center;padding:6px 12px;box-sizing:border-box;overflow-wrap:break-word;overflow:visible;{8}\">{9}</div>",
                        cls, EscapeXmlText(spid), lPct, tPct, wPct, hPct, fillCss, shCss, animCss, pHtml.ToString()));
                }
            }
        }

        private static ParsedSlideData ParseRichSlideXml(RichThemeContext ctx, string slidePath, byte[] xmlBytes)
        {
            XmlDocument doc = new XmlDocument();
            using (MemoryStream ms = new MemoryStream(xmlBytes)) doc.Load(ms);
            XmlNamespaceManager nsm = new XmlNamespaceManager(doc.NameTable);
            nsm.AddNamespace("p", NsP); nsm.AddNamespace("a", NsA); nsm.AddNamespace("r", NsR);

            Dictionary<string, string> slideRels = ReadRelsTargets(ctx, slidePath);
            string bgCss = ParseFillCss(ctx, doc.SelectSingleNode("//p:cSld/p:bg/p:bgPr", nsm), slidePath, nsm);
            if (string.IsNullOrEmpty(bgCss))
            {
                foreach (KeyValuePair<string, string> kv in slideRels)
                {
                    if (kv.Value.IndexOf("slideLayouts/slideLayout", StringComparison.OrdinalIgnoreCase) >= 0)
                    {
                        ZipArchiveEntry le;
                        if (ctx.EntryMap.TryGetValue(kv.Value, out le))
                        {
                            XmlDocument lDoc = new XmlDocument();
                            using (MemoryStream lms = new MemoryStream(ReadEntryBytes(le))) lDoc.Load(lms);
                            bgCss = ParseFillCss(ctx, lDoc.SelectSingleNode("//p:cSld/p:bg/p:bgPr", nsm), kv.Value, nsm);
                        }
                        break;
                    }
                }
            }
            if (string.IsNullOrEmpty(bgCss)) bgCss = "background:#000000;";

            Dictionary<string, RichAnimSpec> animMap = ExtractRichTimingMap(doc, nsm);
            StringBuilder layersHtml = new StringBuilder();
            List<string> metaLines = new List<string>();
            string foundTitle = null;
            XmlNode spTree = doc.SelectSingleNode("//p:cSld/p:spTree", nsm);
            CollectRichLayers(ctx, spTree, slidePath, slideRels, animMap, nsm, 0.0, 0.0, 1.0, 1.0, layersHtml, metaLines, ref foundTitle);

            List<string> escMeta = new List<string>(metaLines.Count);
            foreach (string ml in metaLines) escMeta.Add(EscapeXmlText(ml));
            string metaDiv = "<div class=\"rich-lyrics-meta\" style=\"display:none\">" + string.Join("<br>", escMeta.ToArray()) + "</div>";
            string canvasHtml = "<div class=\"rich-slide-canvas\" style=\"position:relative;width:1920px;height:1080px;overflow:hidden;" + bgCss + "\">" + layersHtml.ToString() + metaDiv + "</div>";
            return new ParsedSlideData
            {
                TitleFound = foundTitle,
                Role = "rich",
                Label = "CIA Animado",
                RawText = string.Join("\n", metaLines.ToArray()),
                Html = canvasHtml,
                Annotations = new List<Dictionary<string, object>>()
            };
        }

        private static List<StartSlideInfo> ReadIndexHyperlinks(ZipArchive zip, Dictionary<int, ZipArchiveEntry> slideEntries, int maxIndexSlide, int minTargetSlide)
        {
            Dictionary<int, StartSlideInfo> byTarget = new Dictionary<int, StartSlideInfo>();
            for (int sn = 1; sn <= maxIndexSlide; sn++)
            {
                ZipArchiveEntry sEntry;
                if (!slideEntries.TryGetValue(sn, out sEntry)) continue;
                string relName = "ppt/slides/_rels/slide" + sn + ".xml.rels";
                ZipArchiveEntry relEntry = null;
                foreach (ZipArchiveEntry e in zip.Entries)
                {
                    if (e.FullName.Replace('\\', '/').Equals(relName, StringComparison.OrdinalIgnoreCase))
                    { relEntry = e; break; }
                }
                if (relEntry == null) continue;

                Dictionary<string, string> relMap = new Dictionary<string, string>();
                XmlDocument rDoc = new XmlDocument();
                using (MemoryStream rms = new MemoryStream(ReadEntryBytes(relEntry))) rDoc.Load(rms);
                if (rDoc.DocumentElement != null)
                {
                    foreach (XmlNode rn in rDoc.DocumentElement.ChildNodes)
                    {
                        if (rn.Attributes != null && rn.Attributes["Id"] != null && rn.Attributes["Target"] != null)
                            relMap[rn.Attributes["Id"].Value] = rn.Attributes["Target"].Value;
                    }
                }

                XmlDocument sDoc = new XmlDocument();
                using (MemoryStream sms = new MemoryStream(ReadEntryBytes(sEntry))) sDoc.Load(sms);
                XmlNamespaceManager nsm = new XmlNamespaceManager(sDoc.NameTable);
                nsm.AddNamespace("p", NsP); nsm.AddNamespace("a", NsA); nsm.AddNamespace("r", NsR);

                XmlNodeList pNodes = sDoc.SelectNodes("//a:p", nsm);
                if (pNodes == null) continue;
                foreach (XmlNode p in pNodes)
                {
                    int targetNum = 0;
                    XmlNodeList hlNodes = p.SelectNodes(".//a:hlinkClick", nsm);
                    if (hlNodes != null)
                    {
                        foreach (XmlNode hl in hlNodes)
                        {
                            if (hl.Attributes == null) continue;
                            XmlAttribute rIdAttr = hl.Attributes["r:id"] ?? hl.Attributes["id", NsR];
                            string rid = rIdAttr != null ? rIdAttr.Value : "";
                            string tgt;
                            if (!relMap.TryGetValue(rid, out tgt)) continue;
                            int tn = ExtractSlideNumber(tgt);
                            if (tn >= minTargetSlide) { targetNum = tn; break; }
                        }
                    }
                    if (targetNum < minTargetSlide || byTarget.ContainsKey(targetNum)) continue;
                    string fullText = Regex.Replace(p.InnerText ?? "", @"\s+", " ").Trim();
                    if (string.IsNullOrEmpty(fullText)) continue;
                    byTarget[targetNum] = new StartSlideInfo
                    {
                        SlideNum = targetNum,
                        NumberStr = fullText,
                        LinkTitle = fullText
                    };
                }
            }
            List<StartSlideInfo> res = new List<StartSlideInfo>(byTarget.Values);
            res.Sort(delegate(StartSlideInfo a, StartSlideInfo b) { return a.SlideNum.CompareTo(b.SlideNum); });
            return res;
        }

        public static Dictionary<string, object> ImportFromBytes(
            SqliteHymnRepository db,
            byte[] pptxBytes,
            string mode,
            long targetCollectionId,
            string customTitle,
            string edition,
            bool preserveCustom,
            string fileName,
            SystemFileLogger logger)
        {
            int defStart = (mode == "add_hymn") ? 1 : 2;
            return ImportFromBytes(db, pptxBytes, mode, targetCollectionId, customTitle, edition, preserveCustom, fileName, defStart, false, logger);
        }

        public static Dictionary<string, object> ImportFromBytes(
            SqliteHymnRepository db,
            byte[] pptxBytes,
            string mode,
            long targetCollectionId,
            string customTitle,
            string edition,
            bool preserveCustom,
            string fileName,
            int startSlide,
            bool keepAnimations,
            SystemFileLogger logger)
        {
            if (pptxBytes == null || pptxBytes.Length == 0)
                throw new ArgumentException("Arquivo PPTX vazio.");
            int contentStartSlide = startSlide >= 1 ? startSlide : ((mode == "add_hymn") ? 1 : 2);

            using (MemoryStream ms = new MemoryStream(pptxBytes))
            using (ZipArchive zip = new ZipArchive(ms, ZipArchiveMode.Read))
            {
                Dictionary<int, ZipArchiveEntry> slideEntries = new Dictionary<int, ZipArchiveEntry>();
                List<int> slideNums = new List<int>();

                foreach (ZipArchiveEntry e in zip.Entries)
                {
                    string fn = e.FullName.Replace('\\', '/');
                    if (fn.StartsWith("ppt/slides/slide", StringComparison.OrdinalIgnoreCase) && fn.EndsWith(".xml", StringComparison.OrdinalIgnoreCase))
                    {
                        int num = ExtractSlideNumber(fn);
                        if (num > 0) { slideEntries[num] = e; slideNums.Add(num); }
                    }
                }
                slideNums.Sort();
                if (slideNums.Count == 0) throw new InvalidOperationException("O arquivo PPTX não contém slides.");

                RichThemeContext richCtx = null;
                if (keepAnimations)
                {
                    richCtx = new RichThemeContext();
                    InitRichTheme(richCtx, zip);
                }

                if (mode == "add_hymn")
                {
                    List<Dictionary<string, object>> slidesPayload = new List<Dictionary<string, object>>();
                    string detectedTitle = null;
                    for (int i = 0; i < slideNums.Count; i++)
                    {
                        int sn = slideNums[i];
                        if (sn < contentStartSlide) continue;
                        string sPath = "ppt/slides/slide" + sn + ".xml";
                        byte[] sBytes = ReadEntryBytes(slideEntries[sn]);
                        ParsedSlideData ps = keepAnimations ? ParseRichSlideXml(richCtx, sPath, sBytes) : ParseSlideXml(sBytes);
                        if (i == 0 && contentStartSlide == 1 && slideNums.Count > 1 && !string.IsNullOrEmpty(ps.RawText))
                        {
                            string[] tokLines = ps.RawText.Split('\n');
                            int numOnly = 0;
                            foreach (string tl in tokLines) if (Regex.IsMatch(tl.Trim(), @"^\d{1,4}$")) numOnly++;
                            if (tokLines.Length > 20 && numOnly >= tokLines.Length * 0.7) continue;
                        }
                        if (string.IsNullOrEmpty(detectedTitle) && !string.IsNullOrEmpty(ps.TitleFound))
                            detectedTitle = ps.TitleFound;
                        bool hasVisual = keepAnimations && (ps.Html ?? "").IndexOf("<img ", StringComparison.OrdinalIgnoreCase) >= 0;
                        if (!string.IsNullOrEmpty((ps.RawText ?? "").Trim()) || hasVisual)
                        {
                            slidesPayload.Add(new Dictionary<string, object>
                            {
                                { "role", ps.Role }, { "label", ps.Label },
                                { "rawText", ps.RawText ?? "" }, { "renderedHtml", ps.Html },
                                { "annotations", ps.Annotations }
                            });
                        }
                    }
                    if (slidesPayload.Count == 0) throw new InvalidOperationException("Nenhum slide válido encontrado a partir do slide " + contentStartSlide + ".");

                    string title = !string.IsNullOrEmpty(customTitle) ? customTitle.Trim() : (!string.IsNullOrEmpty(detectedTitle) ? detectedTitle : Path.GetFileNameWithoutExtension(fileName ?? "Novo Louvor"));
                    string numStr = "";
                    Match tm = TitleNumRegex.Match(title);
                    if (tm.Success) { numStr = tm.Groups[1].Value; title = numStr + " - " + tm.Groups[2].Value.Trim(); }

                    Dictionary<string, object> saved = db.SaveHymn(new Dictionary<string, object>
                    {
                        { "collectionId", targetCollectionId },
                        { "number", numStr },
                        { "title", title },
                        { "source", keepAnimations ? "pptx-import-rich" : "pptx-import" },
                        { "slides", slidesPayload.ToArray() }
                    });
                    if (richCtx != null && richCtx.Assets.Count > 0 && saved != null && saved.ContainsKey("id"))
                        db.SaveMediaAssetsForHymn(Convert.ToInt64(saved["id"]), richCtx.Assets);
                    if (logger != null) logger.Info("PPTX", "Novo louvor importado via PPTX separado", title + " (startSlide=" + contentStartSlide + ", anim=" + keepAnimations + ")");
                    return new Dictionary<string, object>
                    {
                        { "ok", true }, { "mode", "add_hymn" }, { "importedCount", 1 }, { "updatedCount", 0 }, { "skippedCustom", 0 }, { "hymn", saved }
                    };
                }

                // Modo compilação (update_primary ou add_compilation):
                // Se contentStartSlide > 1, lê hiperlinks de índice nos slides 1..(contentStartSlide - 1)
                int maxIdxSlide = Math.Max(1, contentStartSlide - 1);
                List<StartSlideInfo> starts = ReadIndexHyperlinks(zip, slideEntries, maxIdxSlide, contentStartSlide);
                List<Dictionary<string, object>> hymnsToImport = new List<Dictionary<string, object>>();
                int lastSlideNum = slideNums[slideNums.Count - 1];

                if (starts.Count > 0)
                {
                    for (int idx = 0; idx < starts.Count; idx++)
                    {
                        int sFrom = starts[idx].SlideNum;
                        int sTo = (idx + 1 < starts.Count) ? (starts[idx + 1].SlideNum - 1) : lastSlideNum;
                        List<Dictionary<string, object>> hSlides = new List<Dictionary<string, object>>();
                        string foundTitle = null;
                        for (int sn = sFrom; sn <= sTo; sn++)
                        {
                            ZipArchiveEntry se;
                            if (!slideEntries.TryGetValue(sn, out se)) continue;
                            string sPath = "ppt/slides/slide" + sn + ".xml";
                            byte[] sBytes = ReadEntryBytes(se);
                            ParsedSlideData ps = keepAnimations ? ParseRichSlideXml(richCtx, sPath, sBytes) : ParseSlideXml(sBytes);
                            if (string.IsNullOrEmpty(foundTitle) && !string.IsNullOrEmpty(ps.TitleFound))
                                foundTitle = ps.TitleFound;
                            bool hasVisual = keepAnimations && (ps.Html ?? "").IndexOf("<img ", StringComparison.OrdinalIgnoreCase) >= 0;
                            if (!string.IsNullOrEmpty((ps.RawText ?? "").Trim()) || hasVisual)
                            {
                                hSlides.Add(new Dictionary<string, object>
                                {
                                    { "role", ps.Role }, { "label", ps.Label },
                                    { "rawText", ps.RawText ?? "" }, { "renderedHtml", ps.Html },
                                    { "annotations", ps.Annotations }
                                });
                            }
                        }
                        if (hSlides.Count == 0) continue;

                        string rawIdxLbl = (starts[idx].LinkTitle ?? starts[idx].NumberStr ?? "").Trim();
                        // Limpa pontos e número final de entradas tipo "A igreja que ora.......146"
                        Match mTrail = Regex.Match(rawIdxLbl, @"^(.+?)\.{2,}\s*0*(\d{1,4})\s*$");
                        bool hasExplicitNum = Regex.IsMatch(rawIdxLbl, @"^\d{1,4}$") || mTrail.Success;
                        string numClean = hasExplicitNum ? (mTrail.Success ? mTrail.Groups[2].Value : rawIdxLbl) : "";
                        string titleClean;
                        if (!string.IsNullOrEmpty(foundTitle))
                        {
                            Match m = TitleNumRegex.Match(foundTitle);
                            titleClean = (m.Success && hasExplicitNum) ? (numClean + " - " + m.Groups[2].Value.Trim()) : foundTitle;
                        }
                        else if (mTrail.Success)
                        {
                            titleClean = numClean + " - " + mTrail.Groups[1].Value.Trim();
                        }
                        else if (!Regex.IsMatch(rawIdxLbl, @"^\d{1,4}$"))
                        {
                            titleClean = rawIdxLbl;
                        }
                        else
                        {
                            string fl = Convert.ToString(hSlides[0]["rawText"]).Split('\n')[0].Trim();
                            titleClean = numClean + " - " + (string.IsNullOrEmpty(fl) ? ("Louvor " + numClean) : fl);
                        }

                        string uidKey = !string.IsNullOrEmpty(numClean) ? numClean : (idx + 1).ToString();
                        string uidPrefix = (mode == "add_compilation") ? ("user-pptx:" + Guid.NewGuid().ToString("N").Substring(0, 8) + ":" + uidKey) : ("coletanea-2027:" + uidKey);
                        hymnsToImport.Add(new Dictionary<string, object>
                        {
                            { "uid", uidPrefix },
                            { "number", numClean },
                            { "title", titleClean },
                            { "slides", hSlides }
                        });
                    }
                }
                else
                {
                    // Fallback: varre slides >= contentStartSlide dividindo pelos cabeçalhos numerados
                    Dictionary<string, object> curHymn = null;
                    for (int i = 0; i < slideNums.Count; i++)
                    {
                        int sn = slideNums[i];
                        if (sn < contentStartSlide) continue;
                        string sPath = "ppt/slides/slide" + sn + ".xml";
                        byte[] sBytes = ReadEntryBytes(slideEntries[sn]);
                        ParsedSlideData ps = keepAnimations ? ParseRichSlideXml(richCtx, sPath, sBytes) : ParseSlideXml(sBytes);
                        if (!string.IsNullOrEmpty(ps.TitleFound) || curHymn == null)
                        {
                            if (curHymn != null && ((List<Dictionary<string, object>>)curHymn["slides"]).Count > 0)
                                hymnsToImport.Add(curHymn);
                            string rawT = !string.IsNullOrEmpty(ps.TitleFound) ? ps.TitleFound : ("Louvor " + (hymnsToImport.Count + 1));
                            Match m = TitleNumRegex.Match(rawT);
                            string nStr = m.Success ? m.Groups[1].Value : (hymnsToImport.Count + 1).ToString();
                            string tClean = m.Success ? (nStr + " - " + m.Groups[2].Value.Trim()) : rawT;
                            string uidPrefix = (mode == "add_compilation") ? ("user-pptx:" + Guid.NewGuid().ToString("N").Substring(0, 8) + ":" + nStr) : ("coletanea-2027:" + nStr);
                            curHymn = new Dictionary<string, object>
                            {
                                { "uid", uidPrefix },
                                { "number", nStr },
                                { "title", tClean },
                                { "slides", new List<Dictionary<string, object>>() }
                            };
                        }
                        bool hasVisual = keepAnimations && (ps.Html ?? "").IndexOf("<img ", StringComparison.OrdinalIgnoreCase) >= 0;
                        if (!string.IsNullOrEmpty((ps.RawText ?? "").Trim()) || hasVisual)
                        {
                            ((List<Dictionary<string, object>>)curHymn["slides"]).Add(new Dictionary<string, object>
                            {
                                { "role", ps.Role }, { "label", ps.Label },
                                { "rawText", ps.RawText ?? "" }, { "renderedHtml", ps.Html },
                                { "annotations", ps.Annotations }
                            });
                        }
                    }
                    if (curHymn != null && ((List<Dictionary<string, object>>)curHymn["slides"]).Count > 0)
                        hymnsToImport.Add(curHymn);
                }

                if (hymnsToImport.Count == 0)
                    throw new InvalidOperationException("Nenhum louvor reconhecido a partir do slide " + contentStartSlide + ".");

                if (mode == "add_compilation")
                {
                    int impCnt = 0;
                    foreach (Dictionary<string, object> hItem in hymnsToImport)
                    {
                        Dictionary<string, object> savedItem = db.SaveHymn(new Dictionary<string, object>
                        {
                            { "collectionId", targetCollectionId },
                            { "uid", hItem["uid"] },
                            { "number", hItem["number"] },
                            { "title", hItem["title"] },
                            { "source", keepAnimations ? "pptx-compilation-rich" : "pptx-compilation" },
                            { "slides", ((List<Dictionary<string, object>>)hItem["slides"]).ToArray() }
                        });
                        if (richCtx != null && richCtx.Assets.Count > 0 && savedItem != null && savedItem.ContainsKey("id"))
                            db.SaveMediaAssetsForHymn(Convert.ToInt64(savedItem["id"]), richCtx.Assets);
                        impCnt++;
                    }
                    if (logger != null) logger.Info("PPTX", "Compilação importada para usuário", string.Format("total={0}, startSlide={1}, anim={2}", impCnt, contentStartSlide, keepAnimations));
                    return new Dictionary<string, object>
                    {
                        { "ok", true }, { "mode", "add_compilation" }, { "collectionId", targetCollectionId },
                        { "importedCount", impCnt }, { "updatedCount", 0 }, { "skippedCustom", 0 }
                    };
                }

                Dictionary<string, object> impRes = db.ImportOfficialHymnsList(hymnsToImport, edition, preserveCustom);
                if (richCtx != null && richCtx.Assets.Count > 0)
                    db.SaveMediaAssetsForHymn(0, richCtx.Assets);
                if (logger != null) logger.Info("PPTX", "Coletânea principal atualizada via PPTX", string.Format("total={0}, novos={1}, atualizados={2}, startSlide={3}, anim={4}", hymnsToImport.Count, impRes["importedCount"], impRes["updatedCount"], contentStartSlide, keepAnimations));
                return impRes;
            }
        }
    }

    public class ParsedHttpRequest
    {
        public string Method;
        public string RawUrl;
        public string PathName;
        public Dictionary<string, string> Query;
        public Dictionary<string, string> Headers;
        public byte[] BodyBytes;
    }

    public class ProjectionHttpServer : IDisposable
    {
        private static readonly Dictionary<string, string> MimeTypes = new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase)
        {
            { ".html", "text/html; charset=utf-8" },
            { ".js", "application/javascript; charset=utf-8" },
            { ".css", "text/css; charset=utf-8" },
            { ".json", "application/json; charset=utf-8" },
            { ".svg", "image/svg+xml" },
            { ".png", "image/png" },
            { ".jpg", "image/jpeg" },
            { ".jpeg", "image/jpeg" },
            { ".gif", "image/gif" },
            { ".webp", "image/webp" },
            { ".ico", "image/x-icon" },
            { ".woff", "font/woff" },
            { ".woff2", "font/woff2" },
            { ".ttf", "font/ttf" },
            { ".eot", "application/vnd.ms-fontobject" },
            { ".otf", "font/otf" },
            { ".mp4", "video/mp4" },
            { ".avi", "video/x-msvideo" }
        };

        private readonly string _rootDir;
        private readonly string _rootPrefix;
        private readonly SystemFileLogger _logger;
        private readonly SqliteHymnRepository _hymnDb;
        private readonly object _sync = new object();
        private readonly List<Stream> _hostClients = new List<Stream>();
        private readonly List<Stream> _remoteClients = new List<Stream>();

        private Dictionary<string, object> _latestState;
        private Dictionary<string, object> _latestLibrary;
        private string _accessPin;
        private bool _pinEnabled;
        private int _telaoScreenNumber;
        private bool _persistAppDataSettings = true;

        private TcpListener _listener;
        private Thread _acceptThread;
        private volatile bool _running;
        private int _port;

        public Action OnStatusChanged;
        public Action OnOpenTelaoRequested;
        public Action<int> OnScreenSettingChanged;

        public bool PersistAppDataSettings
        {
            get { return _persistAppDataSettings; }
            set { _persistAppDataSettings = value; }
        }

        public int TelaoScreenNumber
        {
            get { lock (_sync) { return _telaoScreenNumber; } }
            set
            {
                int safeVal = (value >= 0 && value <= 16) ? value : 0;
                lock (_sync) { _telaoScreenNumber = safeVal; }
                ServerSettingsManager.SaveSettings(_rootDir, _port > 0 ? _port : 3000, _pinEnabled, safeVal, _persistAppDataSettings);
            }
        }

        public SystemFileLogger Logger { get { return _logger; } }
        public SqliteHymnRepository HymnDb { get { return _hymnDb; } }

        public ProjectionHttpServer(string rootDir, string fixedPin, bool pinEnabled)
            : this(rootDir, fixedPin, pinEnabled, null)
        {
        }

        public ProjectionHttpServer(string rootDir, string fixedPin, bool pinEnabled, SystemFileLogger logger)
        {
            _rootDir = Path.GetFullPath(rootDir);
            _rootPrefix = _rootDir.EndsWith(Path.DirectorySeparatorChar.ToString())
                ? _rootDir
                : _rootDir + Path.DirectorySeparatorChar;
            _logger = logger ?? new SystemFileLogger(_rootDir);
            _hymnDb = new SqliteHymnRepository(_rootDir);
            _pinEnabled = pinEnabled;
            _accessPin = string.IsNullOrEmpty(fixedPin) ? GeneratePin() : fixedPin;
            try
            {
                ServerSettings st = ServerSettingsManager.LoadSettings(_rootDir, true);
                _telaoScreenNumber = st != null ? st.TelaoScreenNumber : 0;
            }
            catch { _telaoScreenNumber = 0; }

            _latestState = new Dictionary<string, object>
            {
                { "activeSlide", 0 },
                { "totalSlides", 0 },
                { "isBlackout", false },
                { "isFrozen", false },
                { "telaoConnected", false },
                { "slides", new object[0] },
                { "queue", new object[0] },
                { "updatedAt", UnixNowMs() }
            };

            _latestLibrary = new Dictionary<string, object>
            {
                { "songs", new object[0] },
                { "warnings", new object[0] },
                { "media", new object[0] },
                { "updatedAt", UnixNowMs() }
            };
        }

        public int Port { get { return _port; } }

        public string Pin
        {
            get { lock (_sync) { return _accessPin; } }
        }

        public bool PinEnabled
        {
            get { lock (_sync) { return _pinEnabled; } }
        }

        public int RemotesCount
        {
            get { lock (_sync) { return _remoteClients.Count; } }
        }

        public bool HostConnected
        {
            get { lock (_sync) { return _hostClients.Count > 0; } }
        }

        public void RegeneratePin()
        {
            lock (_sync)
            {
                _accessPin = GeneratePin();
            }
            NotifyHostStatus();
            RaiseStatusChanged();
        }

        public void SetPinEnabled(bool enabled)
        {
            int curPort;
            lock (_sync)
            {
                _pinEnabled = enabled;
                curPort = _port > 0 ? _port : 3000;
            }
            ServerSettingsManager.SaveSettings(_rootDir, curPort, enabled, _persistAppDataSettings);
            if (_logger != null) _logger.Info("AUTH", "Estado do PIN Wi-Fi alterado pelo servidor", "pinEnabled=" + enabled);
            NotifyHostStatus();
            RaiseStatusChanged();
        }

        public bool RestartPort(int newPort, out string errorMsg)
        {
            errorMsg = null;
            if (newPort < 1024 || newPort > 65535)
            {
                errorMsg = "Porta inválida. Escolha um valor entre 1024 e 65535.";
                return false;
            }

            if (_running && _port == newPort)
            {
                ServerSettingsManager.SaveSettings(_rootDir, newPort, _pinEnabled, _persistAppDataSettings);
                return true;
            }

            int oldPort = _port > 0 ? _port : 3000;
            TcpListener testListener = null;
            try
            {
                // Testa disponibilidade da nova porta antes de interromper o servidor atual
                testListener = new TcpListener(IPAddress.Any, newPort);
                testListener.Start();
            }
            catch (Exception ex)
            {
                if (testListener != null) try { testListener.Stop(); } catch { }
                errorMsg = "Porta " + newPort + " indisponível: " + ex.Message;
                if (_logger != null) _logger.Warn("SERVER", "Falha ao alterar porta do servidor", errorMsg);
                return false;
            }

            try
            {
                Stop();
                Thread.Sleep(80);
                _listener = testListener;
                _port = newPort;
                _running = true;
                _acceptThread = new Thread(AcceptLoop);
                _acceptThread.IsBackground = true;
                _acceptThread.Start();

                ServerSettingsManager.SaveSettings(_rootDir, _port, _pinEnabled, _persistAppDataSettings);
                if (_logger != null) _logger.Info("SERVER", "Porta do servidor alterada com sucesso", string.Format("de {0} para {1}", oldPort, _port));
                NotifyHostStatus();
                RaiseStatusChanged();
                return true;
            }
            catch (Exception ex)
            {
                try { testListener.Stop(); } catch { }
                try { Start(oldPort); } catch { }
                errorMsg = "Erro ao reiniciar servidor na porta " + newPort + ": " + ex.Message;
                return false;
            }
        }

        private static string GeneratePin()
        {
            using (RNGCryptoServiceProvider rng = new RNGCryptoServiceProvider())
            {
                byte[] b = new byte[4];
                rng.GetBytes(b);
                uint val = BitConverter.ToUInt32(b, 0) % 9000u + 1000u;
                return val.ToString();
            }
        }

        private static long UnixNowMs()
        {
            return (long)(DateTime.UtcNow - new DateTime(1970, 1, 1, 0, 0, 0, DateTimeKind.Utc)).TotalMilliseconds;
        }

        private static JavaScriptSerializer CreateSerializer()
        {
            JavaScriptSerializer js = new JavaScriptSerializer();
            js.MaxJsonLength = 32 * 1024 * 1024;
            return js;
        }

        public static bool IsLoopbackAddress(string addr)
        {
            if (string.IsNullOrEmpty(addr)) return false;
            return addr == "127.0.0.1" || addr == "::1" || addr == "::ffff:127.0.0.1";
        }

        public static List<string> ObterIpsLocais()
        {
            List<string> valid = new List<string>();
            List<string> apipa = new List<string>();
            try
            {
                foreach (NetworkInterface ni in NetworkInterface.GetAllNetworkInterfaces())
                {
                    if (ni.OperationalStatus != OperationalStatus.Up) continue;
                    if (ni.NetworkInterfaceType == NetworkInterfaceType.Loopback) continue;
                    IPInterfaceProperties props = ni.GetIPProperties();
                    foreach (UnicastIPAddressInformation ua in props.UnicastAddresses)
                    {
                        if (ua.Address.AddressFamily == AddressFamily.InterNetwork && !IPAddress.IsLoopback(ua.Address))
                        {
                            string ip = ua.Address.ToString();
                            if (ip.StartsWith("169.254.")) apipa.Add(ip);
                            else if (!valid.Contains(ip)) valid.Add(ip);
                        }
                    }
                }
            }
            catch { }
            return valid.Count > 0 ? valid : apipa;
        }

        public void Start(int preferredPort)
        {
            try
            {
                int workerThreads, ioThreads;
                ThreadPool.GetMinThreads(out workerThreads, out ioThreads);
                int targetWorkers = Math.Max(32, Environment.ProcessorCount * 8);
                if (workerThreads < targetWorkers || ioThreads < 32)
                    ThreadPool.SetMinThreads(Math.Max(workerThreads, targetWorkers), Math.Max(ioThreads, 32));
            }
            catch { }

            int maxPort = preferredPort + 10;
            for (int p = preferredPort; p <= maxPort; p++)
            {
                TcpListener candidate = null;
                try
                {
                    candidate = new TcpListener(IPAddress.Any, p);
                    candidate.Start();
                    _listener = candidate;
                    _port = p;
                    _running = true;
                    _acceptThread = new Thread(AcceptLoop);
                    _acceptThread.IsBackground = true;
                    _acceptThread.Start();
                    return;
                }
                catch (SocketException)
                {
                    if (candidate != null) try { candidate.Stop(); } catch { }
                    if (p == maxPort) throw;
                }
            }
        }

        public void Stop()
        {
            _running = false;
            if (_listener != null)
            {
                try { _listener.Stop(); } catch { }
            }
            lock (_sync)
            {
                foreach (Stream s in _hostClients) try { s.Dispose(); } catch { }
                foreach (Stream s in _remoteClients) try { s.Dispose(); } catch { }
                _hostClients.Clear();
                _remoteClients.Clear();
            }
        }

        public void Dispose()
        {
            Stop();
        }

        private void RaiseStatusChanged()
        {
            Action cb = OnStatusChanged;
            if (cb != null)
            {
                try { cb(); } catch { }
            }
        }

        private void AcceptLoop()
        {
            while (_running)
            {
                try
                {
                    TcpClient client = _listener.AcceptTcpClient();
                    ThreadPool.QueueUserWorkItem(delegate { HandleTcpClient(client); });
                }
                catch
                {
                    if (!_running) break;
                }
            }
        }

        private void HandleTcpClient(TcpClient client)
        {
            string remoteAddr = "127.0.0.1";
            try
            {
                client.NoDelay = true;
                client.ReceiveTimeout = 30000;
                client.SendTimeout = 5000;
                IPEndPoint ep = client.Client.RemoteEndPoint as IPEndPoint;
                if (ep != null) remoteAddr = ep.Address.ToString();
                using (client)
                using (NetworkStream stream = client.GetStream())
                {
                    ProcessConnection(stream, remoteAddr, false);
                }
            }
            catch { }
        }

        public void ProcessConnection(Stream stream, string remoteAddr, bool skipSseBlockingLoop)
        {
            ParsedHttpRequest req = ReadHttpRequest(stream);
            if (req == null) return;

            bool isLocalHost = IsLoopbackAddress(remoteAddr);
            string pathName = req.PathName;

            if (pathName == "/api/info" && req.Method == "GET")
            {
                if (!isLocalHost)
                {
                    SendJson(stream, 403, new Dictionary<string, object> {
                        { "ok", false }, { "error", "Acesso permitido apenas no painel local." }
                    });
                    return;
                }
                lock (_sync)
                {
                    AppBuildInfo bi = BuildInfoResolver.GetBuildInfo(_rootDir);
                    SendJson(stream, 200, new Dictionary<string, object> {
                        { "ok", true },
                        { "version", bi.Version },
                        { "commit", bi.Commit },
                        { "commitFull", bi.CommitFull },
                        { "branch", bi.Branch },
                        { "buildSource", bi.Source },
                        { "runtime", "desktop-csharp" },
                        { "port", _port },
                        { "ips", ObterIpsLocais().ToArray() },
                        { "pin", _accessPin },
                        { "pinEnabled", _pinEnabled },
                        { "remotesCount", _remoteClients.Count },
                        { "hostConnected", _hostClients.Count > 0 }
                    });
                }
                return;
            }

            if (pathName == "/api/pin" && req.Method == "POST")
            {
                if (!isLocalHost)
                {
                    SendJson(stream, 403, new Dictionary<string, object> {
                        { "ok", false }, { "error", "Apenas o operador local pode alterar o PIN." }
                    });
                    return;
                }
                try
                {
                    JavaScriptSerializer js = CreateSerializer();
                    string rawJson = req.BodyBytes != null && req.BodyBytes.Length > 0 ? Encoding.UTF8.GetString(req.BodyBytes) : "{}";
                    Dictionary<string, object> body = js.Deserialize<Dictionary<string, object>>(rawJson) ?? new Dictionary<string, object>();
                    bool pinToggled = false;
                    bool newPinEnabled = _pinEnabled;
                    lock (_sync)
                    {
                        if (body.ContainsKey("pinEnabled") && body["pinEnabled"] is bool)
                        {
                            _pinEnabled = (bool)body["pinEnabled"];
                            newPinEnabled = _pinEnabled;
                            pinToggled = true;
                        }
                        object regObj;
                        bool regen = body.TryGetValue("regenerate", out regObj) && regObj is bool && (bool)regObj;
                        if (regen)
                        {
                            _accessPin = GeneratePin();
                        }
                        else if (body.ContainsKey("pin") && body["pin"] is string)
                        {
                            string candidatePin = ((string)body["pin"]).Trim();
                            if (Regex.IsMatch(candidatePin, @"^\d{4,6}$"))
                                _accessPin = candidatePin;
                        }
                    }
                    if (pinToggled)
                    {
                        ServerSettingsManager.SaveSettings(_rootDir, _port > 0 ? _port : 3000, newPinEnabled, _persistAppDataSettings);
                        if (_logger != null) _logger.Info("AUTH", "Estado do PIN Wi-Fi alterado via painel web", "pinEnabled=" + newPinEnabled);
                    }
                    NotifyHostStatus();
                    RaiseStatusChanged();
                    lock (_sync)
                    {
                        SendJson(stream, 200, new Dictionary<string, object> {
                            { "ok", true }, { "pin", _accessPin }, { "pinEnabled", _pinEnabled }
                        });
                    }
                }
                catch
                {
                    SendJson(stream, 400, new Dictionary<string, object> {
                        { "ok", false }, { "error", "Dados inválidos." }
                    });
                }
                return;
            }

            if (pathName == "/api/open-telao" && req.Method == "POST")
            {
                if (!isLocalHost)
                {
                    SendJson(stream, 403, new Dictionary<string, object> {
                        { "ok", false }, { "error", "Acesso permitido apenas no painel local." }
                    });
                    return;
                }
                Action cbOpen = OnOpenTelaoRequested;
                if (cbOpen != null)
                {
                    try { cbOpen(); } catch { }
                }
                SendJson(stream, 200, new Dictionary<string, object> {
                    { "ok", true },
                    { "launched", true },
                    { "telaoScreenNumber", TelaoScreenNumber }
                });
                return;
            }

            if (pathName == "/api/screens")
            {
                if (!isLocalHost)
                {
                    SendJson(stream, 403, new Dictionary<string, object> {
                        { "ok", false }, { "error", "Acesso permitido apenas no painel local." }
                    });
                    return;
                }
                if (req.Method == "POST")
                {
                    try
                    {
                        JavaScriptSerializer js = CreateSerializer();
                        string rawJson = req.BodyBytes != null && req.BodyBytes.Length > 0 ? Encoding.UTF8.GetString(req.BodyBytes) : "{}";
                        Dictionary<string, object> body = js.Deserialize<Dictionary<string, object>>(rawJson) ?? new Dictionary<string, object>();
                        int sn = 0;
                        if (body.ContainsKey("telaoScreenNumber"))
                            sn = Convert.ToInt32(body["telaoScreenNumber"]);
                        TelaoScreenNumber = sn;
                        Action<int> cbScr = OnScreenSettingChanged;
                        if (cbScr != null)
                        {
                            try { cbScr(TelaoScreenNumber); } catch { }
                        }
                    }
                    catch
                    {
                        SendJson(stream, 400, new Dictionary<string, object> {
                            { "ok", false }, { "error", "Parâmetro de tela inválido." }
                        });
                        return;
                    }
                }
                Screen[] ordered = DesktopWindowManager.GetOrderedScreens();
                List<Dictionary<string, object>> scrList = new List<Dictionary<string, object>>();
                for (int si = 0; si < ordered.Length; si++)
                {
                    Screen sc = ordered[si];
                    scrList.Add(new Dictionary<string, object> {
                        { "number", si + 1 },
                        { "deviceName", sc.DeviceName },
                        { "primary", sc.Primary },
                        { "width", sc.Bounds.Width },
                        { "height", sc.Bounds.Height },
                        { "x", sc.Bounds.X },
                        { "y", sc.Bounds.Y }
                    });
                }
                SendJson(stream, 200, new Dictionary<string, object> {
                    { "ok", true },
                    { "telaoScreenNumber", TelaoScreenNumber },
                    { "screens", scrList.ToArray() }
                });
                return;
            }

            if (pathName == "/api/log" && req.Method == "POST")
            {
                if (!isLocalHost && !IsRemoteAuthorized(req))
                {
                    SendJson(stream, 401, new Dictionary<string, object> {
                        { "ok", false }, { "pinRequired", true }
                    });
                    return;
                }
                try
                {
                    JavaScriptSerializer js = CreateSerializer();
                    string rawJson = req.BodyBytes != null && req.BodyBytes.Length > 0 ? Encoding.UTF8.GetString(req.BodyBytes) : "{}";
                    Dictionary<string, object> body = js.Deserialize<Dictionary<string, object>>(rawJson) ?? new Dictionary<string, object>();
                    if (body.ContainsKey("entries") && body["entries"] is System.Collections.IEnumerable)
                    {
                        foreach (object itemObj in (System.Collections.IEnumerable)body["entries"])
                        {
                            Dictionary<string, object> entry = itemObj as Dictionary<string, object>;
                            if (entry == null) continue;
                            string lvl = entry.ContainsKey("level") ? Convert.ToString(entry["level"]) : "INFO";
                            string cat = entry.ContainsKey("source") ? ("CLIENT:" + Convert.ToString(entry["source"])) : (entry.ContainsKey("category") ? Convert.ToString(entry["category"]) : "CLIENT");
                            string msg = entry.ContainsKey("message") ? Convert.ToString(entry["message"]) : "";
                            string det = entry.ContainsKey("details") ? Convert.ToString(entry["details"]) : (entry.ContainsKey("url") ? Convert.ToString(entry["url"]) : "");
                            if (_logger != null) _logger.Write(lvl, cat, msg, det);
                        }
                    }
                    else
                    {
                        string level = body.ContainsKey("level") ? Convert.ToString(body["level"]) : "INFO";
                        string category = body.ContainsKey("category") ? Convert.ToString(body["category"]) : "CLIENT";
                        string message = body.ContainsKey("message") ? Convert.ToString(body["message"]) : "";
                        string details = body.ContainsKey("details") ? Convert.ToString(body["details"]) : "";
                        if (_logger != null) _logger.Write(level, category, message, details);
                    }
                    SendJson(stream, 200, new Dictionary<string, object> { { "ok", true } });
                }
                catch
                {
                    SendJson(stream, 400, new Dictionary<string, object> { { "ok", false }, { "error", "Log inválido." } });
                }
                return;
            }

            // APIs do Banco Relacional SQLite (data/coletanea.db)
            if (pathName == "/api/db/catalog" && req.Method == "GET")
            {
                if (!isLocalHost && !IsRemoteAuthorized(req))
                {
                    SendJson(stream, 401, new Dictionary<string, object> { { "ok", false }, { "pinRequired", true } });
                    return;
                }
                try
                {
                    SendJson(stream, 200, _hymnDb.GetCatalog(false));
                }
                catch (Exception ex)
                {
                    if (_logger != null) _logger.Error("DB", "Erro ao consultar catálogo SQLite", ex.Message);
                    SendJson(stream, 500, new Dictionary<string, object> { { "ok", false }, { "error", ex.Message } });
                }
                return;
            }

            if (pathName == "/api/db/dump" && req.Method == "GET")
            {
                if (!isLocalHost)
                {
                    SendJson(stream, 403, new Dictionary<string, object> { { "ok", false }, { "error", "Acesso local obrigatório." } });
                    return;
                }
                try
                {
                    SendJson(stream, 200, _hymnDb.GetCatalog(true));
                }
                catch (Exception ex)
                {
                    SendJson(stream, 500, new Dictionary<string, object> { { "ok", false }, { "error", ex.Message } });
                }
                return;
            }

            if (pathName == "/api/db/asset" && req.Method == "GET")
            {
                string hashStr;
                req.Query.TryGetValue("hash", out hashStr);
                if (string.IsNullOrEmpty(hashStr) || !Regex.IsMatch(hashStr, "^[a-fA-F0-9]{16,64}$"))
                {
                    SendText(stream, 400, "Hash de mídia inválido");
                    return;
                }
                string mimeType;
                byte[] blob;
                if (!_hymnDb.TryGetMediaAsset(hashStr, out mimeType, out blob) || blob == null || blob.Length == 0)
                {
                    SendText(stream, 404, "Mídia não encontrada");
                    return;
                }
                string head = "HTTP/1.1 200 OK\r\n" +
                    "Content-Type: " + mimeType + "\r\n" +
                    "Cache-Control: public, max-age=604800\r\n" +
                    "Content-Length: " + blob.Length + "\r\n" +
                    "Connection: close\r\n\r\n";
                byte[] hb = Encoding.ASCII.GetBytes(head);
                stream.Write(hb, 0, hb.Length);
                stream.Write(blob, 0, blob.Length);
                stream.Flush();
                return;
            }

            if (pathName == "/api/db/hymn" && req.Method == "GET")
            {
                if (!isLocalHost && !IsRemoteAuthorized(req))
                {
                    SendJson(stream, 401, new Dictionary<string, object> { { "ok", false }, { "pinRequired", true } });
                    return;
                }
                try
                {
                    long hid = 0;
                    string idStr;
                    if (req.Query.TryGetValue("id", out idStr)) long.TryParse(idStr, out hid);
                    string uidStr;
                    req.Query.TryGetValue("uid", out uidStr);
                    Dictionary<string, object> h = _hymnDb.GetHymn(hid, uidStr);
                    if (h == null)
                    {
                        SendJson(stream, 404, new Dictionary<string, object> { { "ok", false }, { "error", "Louvor não encontrado." } });
                        return;
                    }
                    SendJson(stream, 200, new Dictionary<string, object> { { "ok", true }, { "hymn", h } });
                }
                catch (Exception ex)
                {
                    SendJson(stream, 500, new Dictionary<string, object> { { "ok", false }, { "error", ex.Message } });
                }
                return;
            }

            if (pathName == "/api/db/hymn" && req.Method == "POST")
            {
                if (!isLocalHost)
                {
                    SendJson(stream, 403, new Dictionary<string, object> { { "ok", false }, { "error", "Apenas o operador local pode alterar louvores." } });
                    return;
                }
                try
                {
                    JavaScriptSerializer js = CreateSerializer();
                    string rawJson = req.BodyBytes != null && req.BodyBytes.Length > 0 ? Encoding.UTF8.GetString(req.BodyBytes) : "{}";
                    Dictionary<string, object> body = js.Deserialize<Dictionary<string, object>>(rawJson) ?? new Dictionary<string, object>();
                    Dictionary<string, object> saved = _hymnDb.SaveHymn(body);
                    SendJson(stream, 200, new Dictionary<string, object> { { "ok", true }, { "hymn", saved } });
                }
                catch (Exception ex)
                {
                    if (_logger != null) _logger.Error("DB", "Erro ao salvar louvor no SQLite", ex.Message);
                    SendJson(stream, 500, new Dictionary<string, object> { { "ok", false }, { "error", ex.Message } });
                }
                return;
            }

            if (pathName == "/api/db/hymn/delete" && req.Method == "POST")
            {
                if (!isLocalHost)
                {
                    SendJson(stream, 403, new Dictionary<string, object> { { "ok", false }, { "error", "Apenas o operador local pode excluir louvores." } });
                    return;
                }
                try
                {
                    JavaScriptSerializer js = CreateSerializer();
                    string rawJson = req.BodyBytes != null && req.BodyBytes.Length > 0 ? Encoding.UTF8.GetString(req.BodyBytes) : "{}";
                    Dictionary<string, object> body = js.Deserialize<Dictionary<string, object>>(rawJson) ?? new Dictionary<string, object>();
                    long hid = body.ContainsKey("id") && body["id"] != null ? Convert.ToInt64(body["id"]) : 0;
                    string huid = body.ContainsKey("uid") && body["uid"] != null ? Convert.ToString(body["uid"]) : "";
                    bool deleted = _hymnDb.DeleteHymn(hid, huid);
                    SendJson(stream, 200, new Dictionary<string, object> { { "ok", true }, { "deleted", deleted } });
                }
                catch (Exception ex)
                {
                    SendJson(stream, 500, new Dictionary<string, object> { { "ok", false }, { "error", ex.Message } });
                }
                return;
            }

            if (pathName == "/api/db/collection" && req.Method == "POST")
            {
                if (!isLocalHost)
                {
                    SendJson(stream, 403, new Dictionary<string, object> { { "ok", false }, { "error", "Apenas o operador local pode criar coleções." } });
                    return;
                }
                try
                {
                    JavaScriptSerializer js = CreateSerializer();
                    string rawJson = req.BodyBytes != null && req.BodyBytes.Length > 0 ? Encoding.UTF8.GetString(req.BodyBytes) : "{}";
                    Dictionary<string, object> body = js.Deserialize<Dictionary<string, object>>(rawJson) ?? new Dictionary<string, object>();
                    string nm = body.ContainsKey("name") ? Convert.ToString(body["name"]) : "";
                    string ed = body.ContainsKey("edition") ? Convert.ToString(body["edition"]) : "user";
                    Dictionary<string, object> created = _hymnDb.CreateCollection(nm, ed);
                    SendJson(stream, 200, new Dictionary<string, object> { { "ok", true }, { "collection", created } });
                }
                catch (Exception ex)
                {
                    SendJson(stream, 500, new Dictionary<string, object> { { "ok", false }, { "error", ex.Message } });
                }
                return;
            }

            if (pathName == "/api/db/collection/delete" && req.Method == "POST")
            {
                if (!isLocalHost)
                {
                    SendJson(stream, 403, new Dictionary<string, object> { { "ok", false }, { "error", "Apenas o operador local pode excluir pastas." } });
                    return;
                }
                try
                {
                    JavaScriptSerializer js = CreateSerializer();
                    string rawJson = req.BodyBytes != null && req.BodyBytes.Length > 0 ? Encoding.UTF8.GetString(req.BodyBytes) : "{}";
                    Dictionary<string, object> body = js.Deserialize<Dictionary<string, object>>(rawJson) ?? new Dictionary<string, object>();
                    long cid = 0;
                    if (body.ContainsKey("id") && body["id"] != null) cid = Convert.ToInt64(body["id"]);
                    else if (body.ContainsKey("collectionId") && body["collectionId"] != null) cid = Convert.ToInt64(body["collectionId"]);
                    if (cid <= 0)
                    {
                        SendJson(stream, 400, new Dictionary<string, object> { { "ok", false }, { "error", "ID de pasta inválido." } });
                        return;
                    }
                    bool deleted = _hymnDb.DeleteCollection(cid);
                    SendJson(stream, 200, new Dictionary<string, object> { { "ok", true }, { "deleted", deleted }, { "id", cid } });
                }
                catch (Exception ex)
                {
                    if (_logger != null) _logger.Error("DB", "Erro ao excluir pasta no SQLite", ex.Message);
                    SendJson(stream, 500, new Dictionary<string, object> { { "ok", false }, { "error", ex.Message } });
                }
                return;
            }

            if (pathName == "/api/db/collection/rename" && req.Method == "POST")
            {
                if (!isLocalHost)
                {
                    SendJson(stream, 403, new Dictionary<string, object> { { "ok", false }, { "error", "Apenas o operador local pode renomear pastas." } });
                    return;
                }
                try
                {
                    JavaScriptSerializer js = CreateSerializer();
                    string rawJson = req.BodyBytes != null && req.BodyBytes.Length > 0 ? Encoding.UTF8.GetString(req.BodyBytes) : "{}";
                    Dictionary<string, object> body = js.Deserialize<Dictionary<string, object>>(rawJson) ?? new Dictionary<string, object>();
                    long cid = 0;
                    if (body.ContainsKey("id") && body["id"] != null) cid = Convert.ToInt64(body["id"]);
                    else if (body.ContainsKey("collectionId") && body["collectionId"] != null) cid = Convert.ToInt64(body["collectionId"]);
                    string nm = body.ContainsKey("name") ? Convert.ToString(body["name"]) : "";
                    Dictionary<string, object> renamed = _hymnDb.RenameCollection(cid, nm);
                    SendJson(stream, 200, new Dictionary<string, object> { { "ok", true }, { "collection", renamed } });
                }
                catch (Exception ex)
                {
                    SendJson(stream, 500, new Dictionary<string, object> { { "ok", false }, { "error", ex.Message } });
                }
                return;
            }

            if (pathName == "/api/db/assets" && req.Method == "POST")
            {
                if (!isLocalHost)
                {
                    SendJson(stream, 403, new Dictionary<string, object> { { "ok", false }, { "error", "Acesso local obrigatório." } });
                    return;
                }
                try
                {
                    JavaScriptSerializer js = CreateSerializer();
                    string rawJson = req.BodyBytes != null && req.BodyBytes.Length > 0 ? Encoding.UTF8.GetString(req.BodyBytes) : "{}";
                    Dictionary<string, object> body = js.Deserialize<Dictionary<string, object>>(rawJson) ?? new Dictionary<string, object>();
                    long cid = body.ContainsKey("collectionId") && body["collectionId"] != null ? Convert.ToInt64(body["collectionId"]) : 0;
                    object[] mediaArr = (body.ContainsKey("media") && body["media"] is System.Collections.ArrayList) ? ((System.Collections.ArrayList)body["media"]).ToArray() : null;
                    object[] warnArr = (body.ContainsKey("warnings") && body["warnings"] is System.Collections.ArrayList) ? ((System.Collections.ArrayList)body["warnings"]).ToArray() : null;
                    _hymnDb.SaveCollectionAssets(cid, mediaArr, warnArr);
                    SendJson(stream, 200, new Dictionary<string, object> { { "ok", true } });
                }
                catch (Exception ex)
                {
                    SendJson(stream, 500, new Dictionary<string, object> { { "ok", false }, { "error", ex.Message } });
                }
                return;
            }

            if (pathName == "/api/db/import-pptx" && req.Method == "POST")
            {
                if (!isLocalHost)
                {
                    SendJson(stream, 403, new Dictionary<string, object> { { "ok", false }, { "error", "Apenas o operador local pode importar PPTX." } });
                    return;
                }
                try
                {
                    string mode = "update_primary";
                    byte[] pptxBytes = null;
                    long colId = 0;
                    string customTitle = "";
                    string edition = "2027";
                    string fileName = "louvor.pptx";
                    bool preserveCustom = true;
                    int startSlide = 0;
                    bool keepAnimations = false;

                    string cTypeHdr;
                    bool isBinary = req.Headers.TryGetValue("content-type", out cTypeHdr) && cTypeHdr.IndexOf("application/octet-stream", StringComparison.OrdinalIgnoreCase) >= 0;
                    if (isBinary)
                    {
                        pptxBytes = req.BodyBytes ?? new byte[0];
                        string qv;
                        if (req.Query.TryGetValue("mode", out qv) && !string.IsNullOrEmpty(qv)) mode = qv;
                        if (req.Query.TryGetValue("collectionId", out qv)) long.TryParse(qv, out colId);
                        if (req.Query.TryGetValue("customTitle", out qv)) customTitle = qv ?? "";
                        if (req.Query.TryGetValue("edition", out qv) && !string.IsNullOrEmpty(qv)) edition = qv;
                        if (req.Query.TryGetValue("fileName", out qv) && !string.IsNullOrEmpty(qv)) fileName = qv;
                        if (req.Query.TryGetValue("preserveCustom", out qv)) preserveCustom = !string.Equals(qv, "false", StringComparison.OrdinalIgnoreCase);
                        if (req.Query.TryGetValue("startSlide", out qv)) int.TryParse(qv, out startSlide);
                        if (req.Query.TryGetValue("keepAnimations", out qv)) keepAnimations = string.Equals(qv, "true", StringComparison.OrdinalIgnoreCase) || qv == "1";
                    }
                    else
                    {
                        JavaScriptSerializer js = CreateSerializer();
                        js.MaxJsonLength = 192 * 1024 * 1024;
                        string rawJson = req.BodyBytes != null && req.BodyBytes.Length > 0 ? Encoding.UTF8.GetString(req.BodyBytes) : "{}";
                        Dictionary<string, object> body = js.Deserialize<Dictionary<string, object>>(rawJson) ?? new Dictionary<string, object>();
                        mode = body.ContainsKey("mode") ? Convert.ToString(body["mode"]) : "update_primary";
                        string b64 = body.ContainsKey("base64Data") ? Convert.ToString(body["base64Data"]) : "";
                        int comma = b64.IndexOf(',');
                        if (comma >= 0 && comma < 128) b64 = b64.Substring(comma + 1);
                        pptxBytes = Convert.FromBase64String(b64);
                        colId = body.ContainsKey("collectionId") && body["collectionId"] != null ? Convert.ToInt64(body["collectionId"]) : 0;
                        customTitle = body.ContainsKey("customTitle") ? Convert.ToString(body["customTitle"]) : "";
                        edition = body.ContainsKey("edition") ? Convert.ToString(body["edition"]) : "2027";
                        fileName = body.ContainsKey("fileName") ? Convert.ToString(body["fileName"]) : "louvor.pptx";
                        preserveCustom = !(body.ContainsKey("preserveCustom") && body["preserveCustom"] is bool && !((bool)body["preserveCustom"]));
                        if (body.ContainsKey("startSlide") && body["startSlide"] != null) startSlide = Convert.ToInt32(body["startSlide"]);
                        if (body.ContainsKey("keepAnimations") && body["keepAnimations"] is bool) keepAnimations = (bool)body["keepAnimations"];
                    }

                    Dictionary<string, object> impRes = PptxImporter.ImportFromBytes(_hymnDb, pptxBytes, mode, colId, customTitle, edition, preserveCustom, fileName, startSlide, keepAnimations, _logger);
                    SendJson(stream, 200, impRes);
                }
                catch (Exception ex)
                {
                    if (_logger != null) _logger.Error("PPTX", "Erro ao importar PPTX", ex.Message);
                    SendJson(stream, 500, new Dictionary<string, object> { { "ok", false }, { "error", ex.Message } });
                }
                return;
            }

            if (pathName == "/api/db/files" && req.Method == "GET")
            {
                if (!isLocalHost)
                {
                    SendJson(stream, 403, new Dictionary<string, object> { { "ok", false }, { "error", "Acesso local obrigatório." } });
                    return;
                }
                SendJson(stream, 200, new Dictionary<string, object> {
                    { "ok", true },
                    { "files", _hymnDb.ListDatabaseFiles() }
                });
                return;
            }

            if (pathName == "/api/db/merge-local" && req.Method == "POST")
            {
                if (!isLocalHost)
                {
                    SendJson(stream, 403, new Dictionary<string, object> { { "ok", false }, { "error", "Acesso local obrigatório." } });
                    return;
                }
                try
                {
                    string targetDb = req.Query.ContainsKey("target") ? req.Query["target"] : "auto";
                    string fileName = req.Query.ContainsKey("fileName") ? req.Query["fileName"] : "update.db";
                    bool removeDel = !req.Query.ContainsKey("removeDeleted") || !string.Equals(req.Query["removeDeleted"], "false", StringComparison.OrdinalIgnoreCase);
                    byte[] dbBytes = req.BodyBytes;
                    if (dbBytes == null || dbBytes.Length < 100)
                    {
                        SendJson(stream, 400, new Dictionary<string, object> { { "ok", false }, { "error", "Envie o arquivo .db binário via application/octet-stream." } });
                        return;
                    }
                    Dictionary<string, object> mRes = _hymnDb.MergeLocalDatabaseBytes(targetDb, dbBytes, fileName, removeDel, _logger);
                    SendJson(stream, (mRes.ContainsKey("ok") && (bool)mRes["ok"]) ? 200 : 500, mRes);
                }
                catch (Exception ex)
                {
                    SendJson(stream, 500, new Dictionary<string, object> { { "ok", false }, { "error", ex.Message } });
                }
                return;
            }

            if (pathName == "/api/update/check" && req.Method == "GET")
            {
                if (!isLocalHost)
                {
                    SendJson(stream, 403, new Dictionary<string, object> { { "ok", false }, { "error", "Acesso local obrigatório." } });
                    return;
                }
                UpdateCheckResult chk = SystemUpdater.CheckForUpdates(_rootDir);
                if (chk.Ok)
                {
                    SendJson(stream, 200, new Dictionary<string, object> {
                        { "ok", true },
                        { "updateAvailable", chk.UpdateAvailable },
                        { "localSha", chk.LocalSha ?? "" },
                        { "remoteSha", chk.RemoteSha ?? "" },
                        { "message", chk.CommitMessage ?? "" },
                        { "date", chk.CommitDate ?? "" },
                        { "databases", _hymnDb.ListDatabaseFiles() }
                    });
                }
                else
                {
                    SendJson(stream, 500, new Dictionary<string, object> { { "ok", false }, { "error", chk.Error ?? "Falha ao checar atualizações." } });
                }
                return;
            }

            if (pathName == "/api/update/apply" && req.Method == "POST")
            {
                if (!isLocalHost)
                {
                    SendJson(stream, 403, new Dictionary<string, object> { { "ok", false }, { "error", "Acesso local obrigatório." } });
                    return;
                }
                UpdateSelectionOptions opts = new UpdateSelectionOptions();
                try
                {
                    string rawJson = (req.BodyBytes != null && req.BodyBytes.Length > 0) ? Encoding.UTF8.GetString(req.BodyBytes).Trim() : "";
                    if (!string.IsNullOrEmpty(rawJson) && rawJson.StartsWith("{"))
                    {
                        JavaScriptSerializer js = CreateSerializer();
                        Dictionary<string, object> b = js.Deserialize<Dictionary<string, object>>(rawJson);
                        if (b != null)
                        {
                            if (b.ContainsKey("updateAppFiles")) opts.UpdateAppFiles = Convert.ToBoolean(b["updateAppFiles"]);
                            if (b.ContainsKey("updateColetanea")) opts.UpdateColetanea = Convert.ToBoolean(b["updateColetanea"]);
                            if (b.ContainsKey("updateCiasAnimada")) opts.UpdateCiasAnimada = Convert.ToBoolean(b["updateCiasAnimada"]);
                            if (b.ContainsKey("updateCiasSemAnimacao")) opts.UpdateCiasSemAnimacao = Convert.ToBoolean(b["updateCiasSemAnimacao"]);
                            if (b.ContainsKey("updateUserDb")) opts.UpdateUserDb = Convert.ToBoolean(b["updateUserDb"]);
                            if (b.ContainsKey("removeDeletedOfficial")) opts.RemoveDeletedOfficial = Convert.ToBoolean(b["removeDeletedOfficial"]);
                        }
                    }
                }
                catch { }

                UpdateApplyResult appRes = SystemUpdater.DownloadAndApply(_rootDir, opts, _logger);
                if (appRes.Ok)
                {
                    Dictionary<string, object> mDict = appRes.MergeSummary != null
                        ? new Dictionary<string, object> {
                            { "added", appRes.MergeSummary.Added },
                            { "updated", appRes.MergeSummary.Updated },
                            { "removed", appRes.MergeSummary.Removed },
                            { "preserved", appRes.MergeSummary.Preserved },
                            { "unchanged", appRes.MergeSummary.Unchanged }
                        }
                        : null;
                    SendJson(stream, 200, new Dictionary<string, object> {
                        { "ok", true },
                        { "updatedFiles", appRes.UpdatedFiles },
                        { "sha", appRes.RemoteSha ?? "" },
                        { "requiresExeSwap", appRes.RequiresExeSwap },
                        { "mergeSummary", mDict }
                    });
                }
                else
                {
                    SendJson(stream, 500, new Dictionary<string, object> { { "ok", false }, { "error", appRes.Error ?? "Falha ao atualizar." } });
                }
                return;
            }

            if (pathName == "/api/remote-check" && req.Method == "GET")
            {
                if (!IsRemoteAuthorized(req))
                {
                    SendJson(stream, 401, new Dictionary<string, object> {
                        { "ok", false }, { "pinRequired", true }, { "error", "PIN incorreto." }
                    });
                    return;
                }
                lock (_sync)
                {
                    SendJson(stream, 200, new Dictionary<string, object> {
                        { "ok", true },
                        { "pinEnabled", _pinEnabled },
                        { "hostConnected", _hostClients.Count > 0 },
                        { "state", _latestState }
                    });
                }
                return;
            }

            if (pathName == "/api/events" && req.Method == "GET")
            {
                string role;
                if (!req.Query.TryGetValue("role", out role) || string.IsNullOrEmpty(role))
                    role = "remote";

                if (role == "host")
                {
                    if (!isLocalHost)
                    {
                        SendJson(stream, 403, new Dictionary<string, object> {
                            { "ok", false }, { "error", "Registro de host permitido apenas localmente." }
                        });
                        return;
                    }
                    WriteSseHeaders(stream);
                    lock (_sync) { _hostClients.Add(stream); }
                    NotifyHostStatus();
                    BroadcastRemotes("host_status", new Dictionary<string, object> { { "hostConnected", true } });
                    RaiseStatusChanged();

                    if (skipSseBlockingLoop) return;
                    try
                    {
                        RunSseKeepAliveLoop(stream);
                    }
                    finally
                    {
                        lock (_sync) { _hostClients.Remove(stream); }
                        bool anyHost;
                        lock (_sync) { anyHost = _hostClients.Count > 0; }
                        BroadcastRemotes("host_status", new Dictionary<string, object> { { "hostConnected", anyHost } });
                        RaiseStatusChanged();
                    }
                    return;
                }

                if (!IsRemoteAuthorized(req))
                {
                    SendJson(stream, 401, new Dictionary<string, object> {
                        { "ok", false }, { "pinRequired", true }, { "error", "PIN inválido ou ausente." }
                    });
                    return;
                }

                WriteSseHeaders(stream);
                Dictionary<string, object> snapCopy;
                bool hostUp;
                lock (_sync)
                {
                    _remoteClients.Add(stream);
                    snapCopy = _latestState;
                    hostUp = _hostClients.Count > 0;
                }
                SendSseEvent(stream, "state", snapCopy);
                SendSseEvent(stream, "host_status", new Dictionary<string, object> { { "hostConnected", hostUp } });
                NotifyHostStatus();
                RaiseStatusChanged();

                if (skipSseBlockingLoop) return;
                try
                {
                    RunSseKeepAliveLoop(stream);
                }
                finally
                {
                    lock (_sync) { _remoteClients.Remove(stream); }
                    NotifyHostStatus();
                    RaiseStatusChanged();
                }
                return;
            }

            if (pathName == "/api/state")
            {
                if (req.Method == "POST")
                {
                    if (!isLocalHost)
                    {
                        SendJson(stream, 403, new Dictionary<string, object> {
                            { "ok", false }, { "error", "Apenas o painel local publica estado." }
                        });
                        return;
                    }
                    try
                    {
                        JavaScriptSerializer js = CreateSerializer();
                        string rawJson = req.BodyBytes != null && req.BodyBytes.Length > 0 ? Encoding.UTF8.GetString(req.BodyBytes) : "{}";
                        Dictionary<string, object> body = js.Deserialize<Dictionary<string, object>>(rawJson) ?? new Dictionary<string, object>();
                        Dictionary<string, object> snapshot;
                        int remotes;
                        lock (_sync)
                        {
                            Dictionary<string, object> nextState = new Dictionary<string, object>(_latestState);
                            foreach (KeyValuePair<string, object> kv in body)
                            {
                                nextState[kv.Key] = kv.Value;
                            }
                            nextState["updatedAt"] = UnixNowMs();
                            _latestState = nextState;
                            snapshot = _latestState;
                            remotes = _remoteClients.Count;
                        }
                        BroadcastRemotes("state", snapshot);
                        SendJson(stream, 200, new Dictionary<string, object> { { "ok", true }, { "remotesCount", remotes } });
                    }
                    catch
                    {
                        SendJson(stream, 400, new Dictionary<string, object> { { "ok", false }, { "error", "Estado inválido." } });
                    }
                    return;
                }
                if (req.Method == "GET")
                {
                    if (!isLocalHost && !IsRemoteAuthorized(req))
                    {
                        SendJson(stream, 401, new Dictionary<string, object> { { "ok", false }, { "pinRequired", true } });
                        return;
                    }
                    lock (_sync)
                    {
                        SendJson(stream, 200, new Dictionary<string, object> {
                            { "ok", true }, { "hostConnected", _hostClients.Count > 0 }, { "state", _latestState }
                        });
                    }
                    return;
                }
            }

            if (pathName == "/api/library")
            {
                if (req.Method == "POST")
                {
                    if (!isLocalHost)
                    {
                        SendJson(stream, 403, new Dictionary<string, object> {
                            { "ok", false }, { "error", "Apenas o painel local atualiza acervo." }
                        });
                        return;
                    }
                    try
                    {
                        JavaScriptSerializer js = CreateSerializer();
                        string rawJson = req.BodyBytes != null && req.BodyBytes.Length > 0 ? Encoding.UTF8.GetString(req.BodyBytes) : "{}";
                        Dictionary<string, object> body = js.Deserialize<Dictionary<string, object>>(rawJson) ?? new Dictionary<string, object>();
                        long ts = UnixNowMs();
                        lock (_sync)
                        {
                            _latestLibrary = new Dictionary<string, object> {
                                { "songs", body.ContainsKey("songs") ? body["songs"] : new object[0] },
                                { "warnings", body.ContainsKey("warnings") ? body["warnings"] : new object[0] },
                                { "media", body.ContainsKey("media") ? body["media"] : new object[0] },
                                { "updatedAt", ts }
                            };
                        }
                        BroadcastRemotes("library_updated", new Dictionary<string, object> { { "updatedAt", ts } });
                        SendJson(stream, 200, new Dictionary<string, object> { { "ok", true } });
                    }
                    catch
                    {
                        SendJson(stream, 400, new Dictionary<string, object> { { "ok", false }, { "error", "Acervo inválido." } });
                    }
                    return;
                }
                if (req.Method == "GET")
                {
                    if (!isLocalHost && !IsRemoteAuthorized(req))
                    {
                        SendJson(stream, 401, new Dictionary<string, object> { { "ok", false }, { "pinRequired", true } });
                        return;
                    }
                    lock (_sync)
                    {
                        SendJson(stream, 200, new Dictionary<string, object> { { "ok", true }, { "library", _latestLibrary } });
                    }
                    return;
                }
            }

            if (pathName == "/api/command" && req.Method == "POST")
            {
                if (!isLocalHost && !IsRemoteAuthorized(req))
                {
                    SendJson(stream, 401, new Dictionary<string, object> {
                        { "ok", false }, { "pinRequired", true }, { "error", "PIN inválido." }
                    });
                    return;
                }
                bool hasHost;
                lock (_sync) { hasHost = _hostClients.Count > 0; }
                if (!hasHost)
                {
                    SendJson(stream, 503, new Dictionary<string, object> {
                        { "ok", false }, { "error", "O painel principal (index.html) não está aberto no computador." }
                    });
                    return;
                }
                try
                {
                    JavaScriptSerializer js = CreateSerializer();
                    string rawJson = req.BodyBytes != null && req.BodyBytes.Length > 0 ? Encoding.UTF8.GetString(req.BodyBytes) : "{}";
                    Dictionary<string, object> body = js.Deserialize<Dictionary<string, object>>(rawJson);
                    if (body == null || !body.ContainsKey("type") || body["type"] == null || string.IsNullOrEmpty(body["type"].ToString()))
                    {
                        SendJson(stream, 400, new Dictionary<string, object> { { "ok", false }, { "error", "Comando inválido." } });
                        return;
                    }
                    body["receivedAt"] = UnixNowMs();
                    BroadcastHosts("command", body);
                    SendJson(stream, 200, new Dictionary<string, object> { { "ok", true } });
                }
                catch
                {
                    SendJson(stream, 400, new Dictionary<string, object> { { "ok", false }, { "error", "JSON de comando inválido." } });
                }
                return;
            }

            if (req.Method == "GET" || req.Method == "HEAD")
            {
                ServeStaticFile(req, stream);
                return;
            }

            SendJson(stream, 405, new Dictionary<string, object> { { "ok", false }, { "error", "Method Not Allowed" } });
        }

        private bool IsRemoteAuthorized(ParsedHttpRequest req)
        {
            lock (_sync)
            {
                if (!_pinEnabled) return true;
                string provided = "";
                string hdr;
                if (req.Headers.TryGetValue("x-remote-pin", out hdr) && !string.IsNullOrEmpty(hdr))
                    provided = hdr.Trim();
                else if (req.Query.TryGetValue("pin", out hdr) && !string.IsNullOrEmpty(hdr))
                    provided = hdr.Trim();
                return provided.Length > 0 && provided == _accessPin;
            }
        }

        private void NotifyHostStatus()
        {
            Dictionary<string, object> payload;
            lock (_sync)
            {
                payload = new Dictionary<string, object> {
                    { "count", _remoteClients.Count },
                    { "pinEnabled", _pinEnabled },
                    { "pin", _accessPin }
                };
            }
            BroadcastHosts("remotes", payload);
        }

        private void BroadcastHosts(string eventName, object dataObj)
        {
            BroadcastToList(_hostClients, eventName, dataObj);
        }

        private void BroadcastRemotes(string eventName, object dataObj)
        {
            BroadcastToList(_remoteClients, eventName, dataObj);
        }

        private void BroadcastToList(List<Stream> targets, string eventName, object dataObj)
        {
            List<Stream> snapshot;
            lock (_sync) { snapshot = new List<Stream>(targets); }
            if (snapshot.Count == 0) return;

            byte[] frame = BuildSseFrame(eventName, dataObj);
            List<Stream> asyncTargets = null;
            foreach (Stream s in snapshot)
            {
                if (s is NetworkStream)
                {
                    if (asyncTargets == null) asyncTargets = new List<Stream>();
                    asyncTargets.Add(s);
                }
                else
                {
                    try
                    {
                        lock (s)
                        {
                            s.Write(frame, 0, frame.Length);
                            s.Flush();
                        }
                    }
                    catch
                    {
                        lock (_sync) { targets.Remove(s); }
                    }
                }
            }
            if (asyncTargets != null)
            {
                ThreadPool.QueueUserWorkItem(delegate {
                    foreach (Stream ns in asyncTargets)
                    {
                        try
                        {
                            lock (ns)
                            {
                                ns.Write(frame, 0, frame.Length);
                                ns.Flush();
                            }
                        }
                        catch
                        {
                            lock (_sync) { targets.Remove(ns); }
                        }
                    }
                });
            }
        }

        private void SendSseEvent(Stream s, string eventName, object dataObj)
        {
            byte[] frame = BuildSseFrame(eventName, dataObj);
            lock (s)
            {
                s.Write(frame, 0, frame.Length);
                s.Flush();
            }
        }

        private static byte[] BuildSseFrame(string eventName, object dataObj)
        {
            JavaScriptSerializer js = CreateSerializer();
            string frame = "event: " + eventName + "\ndata: " + js.Serialize(dataObj) + "\n\n";
            return Encoding.UTF8.GetBytes(frame);
        }

        private void RunSseKeepAliveLoop(Stream stream)
        {
            byte[] ping = Encoding.UTF8.GetBytes(": ping\n\n");
            while (_running)
            {
                Thread.Sleep(15000);
                if (!_running) break;
                try
                {
                    lock (stream)
                    {
                        stream.Write(ping, 0, ping.Length);
                        stream.Flush();
                    }
                }
                catch
                {
                    break;
                }
            }
        }

        private void ServeStaticFile(ParsedHttpRequest req, Stream stream)
        {
            string reqPath = req.PathName;
            if (string.IsNullOrEmpty(reqPath) || reqPath == "/") reqPath = "/index.html";
            if (string.Equals(reqPath, "/favicon.ico", StringComparison.OrdinalIgnoreCase)) reqPath = "/imagens/ProjecaoICM.ico";
            string relPath = reqPath.TrimStart('/').Replace('/', Path.DirectorySeparatorChar);

            string resolved;
            try
            {
                resolved = Path.GetFullPath(Path.Combine(_rootDir, relPath));
            }
            catch
            {
                SendText(stream, 403, "Acesso negado");
                return;
            }

            if (!resolved.StartsWith(_rootPrefix, StringComparison.OrdinalIgnoreCase) && !string.Equals(resolved, _rootDir, StringComparison.OrdinalIgnoreCase))
            {
                SendText(stream, 403, "Acesso negado");
                return;
            }

            string baseName = Path.GetFileName(resolved).ToLowerInvariant();
            string ext = Path.GetExtension(resolved).ToLowerInvariant();
            string relLower = resolved.Substring(_rootPrefix.Length).ToLowerInvariant();
            if (baseName.StartsWith(".") || relLower.StartsWith("desktop" + Path.DirectorySeparatorChar) || relLower.StartsWith(".git") ||
                baseName == "server.js" || baseName == "iniciar_com_wifi.bat" || baseName == "server_settings.json" ||
                baseName == "updater_config.json" || baseName == "projecao_icm_log.txt" ||
                baseName == "coletanea.db" || baseName == "coletanea.db-wal" || baseName == "coletanea.db-shm" ||
                baseName == "cias.db" || baseName == "cias.db-wal" || baseName == "cias.db-shm" ||
                ext == ".db" || ext == ".db-wal" || ext == ".db-shm" ||
                ext == ".exe" || ext == ".cs" || ext == ".ps1" || ext == ".pptx")
            {
                SendText(stream, 403, "Acesso restrito");
                return;
            }

            if (!File.Exists(resolved))
            {
                if (_logger != null) _logger.Warn("HTTP", "Arquivo estático não encontrado (404)", reqPath);
                SendText(stream, 404, "Arquivo não encontrado");
                return;
            }

            FileInfo fi = new FileInfo(resolved);
            string contentType;
            if (!MimeTypes.TryGetValue(ext, out contentType)) contentType = "application/octet-stream";

            string rangeHeader;
            if (req.Headers.TryGetValue("range", out rangeHeader) && !string.IsNullOrEmpty(rangeHeader))
            {
                Match m = Regex.Match(rangeHeader, @"bytes=(\d*)-(\d*)");
                if (m.Success && fi.Length > 0)
                {
                    long start = string.IsNullOrEmpty(m.Groups[1].Value) ? 0 : long.Parse(m.Groups[1].Value);
                    long end = string.IsNullOrEmpty(m.Groups[2].Value) ? fi.Length - 1 : Math.Min(fi.Length - 1, long.Parse(m.Groups[2].Value));
                    if (start <= end && start < fi.Length)
                    {
                        long len = (end - start) + 1;
                        string head = "HTTP/1.1 206 Partial Content\r\n" +
                            "Content-Range: bytes " + start + "-" + end + "/" + fi.Length + "\r\n" +
                            "Accept-Ranges: bytes\r\n" +
                            "Content-Length: " + len + "\r\n" +
                            "Content-Type: " + contentType + "\r\n" +
                            "Connection: close\r\n\r\n";
                        byte[] hb = Encoding.ASCII.GetBytes(head);
                        stream.Write(hb, 0, hb.Length);
                        if (req.Method != "HEAD")
                            CopyFileSlice(resolved, stream, start, len);
                        stream.Flush();
                        return;
                    }
                }
            }

            bool cacheImmutable = relLower.StartsWith("fontes" + Path.DirectorySeparatorChar) ||
                relLower.StartsWith("bible" + Path.DirectorySeparatorChar) ||
                baseName.Contains("jquery") || baseName.Contains("bootstrap") ||
                baseName.Contains("fontawesome") || baseName == "reveal.js" || baseName == "popper.min.js";
            bool cacheImages = relLower.StartsWith("imagens" + Path.DirectorySeparatorChar);
            string cacheHeader = cacheImmutable
                ? "Cache-Control: public, max-age=86400\r\n"
                : (cacheImages ? "Cache-Control: public, max-age=3600\r\n" : "Cache-Control: no-cache\r\n");

            string okHead = "HTTP/1.1 200 OK\r\n" +
                "Content-Type: " + contentType + "\r\n" +
                "Content-Length: " + fi.Length + "\r\n" +
                cacheHeader +
                "Accept-Ranges: bytes\r\n" +
                "Connection: close\r\n\r\n";
            byte[] okBytes = Encoding.ASCII.GetBytes(okHead);
            stream.Write(okBytes, 0, okBytes.Length);
            if (req.Method != "HEAD")
                CopyFileSlice(resolved, stream, 0, fi.Length);
            stream.Flush();
        }

        private static void CopyFileSlice(string filePath, Stream dest, long start, long count)
        {
            byte[] buf = new byte[65536];
            using (FileStream fs = new FileStream(filePath, FileMode.Open, FileAccess.Read, FileShare.ReadWrite))
            {
                fs.Seek(start, SeekOrigin.Begin);
                long remaining = count;
                while (remaining > 0)
                {
                    int toRead = (int)Math.Min(buf.Length, remaining);
                    int n = fs.Read(buf, 0, toRead);
                    if (n <= 0) break;
                    try
                    {
                        dest.Write(buf, 0, n);
                    }
                    catch
                    {
                        // Conexão encerrada pelo cliente prematuramente (ex: seek ou aba fechada)
                        break;
                    }
                    remaining -= n;
                }
            }
        }

        private static void WriteSseHeaders(Stream stream)
        {
            string head = "HTTP/1.1 200 OK\r\n" +
                "Content-Type: text/event-stream; charset=utf-8\r\n" +
                "Cache-Control: no-cache, no-transform\r\n" +
                "Connection: keep-alive\r\n\r\n";
            byte[] bytes = Encoding.ASCII.GetBytes(head);
            stream.Write(bytes, 0, bytes.Length);
            stream.Flush();
        }

        private static void SendJson(Stream stream, int code, object payload)
        {
            JavaScriptSerializer js = CreateSerializer();
            byte[] body = Encoding.UTF8.GetBytes(js.Serialize(payload));
            string head = "HTTP/1.1 " + code + " " + StatusText(code) + "\r\n" +
                "Content-Type: application/json; charset=utf-8\r\n" +
                "Cache-Control: no-store\r\n" +
                "Content-Length: " + body.Length + "\r\n" +
                "Connection: close\r\n\r\n";
            byte[] hb = Encoding.ASCII.GetBytes(head);
            stream.Write(hb, 0, hb.Length);
            stream.Write(body, 0, body.Length);
            stream.Flush();
        }

        private static void SendText(Stream stream, int code, string text)
        {
            byte[] body = Encoding.UTF8.GetBytes(text);
            string head = "HTTP/1.1 " + code + " " + StatusText(code) + "\r\n" +
                "Content-Type: text/plain; charset=utf-8\r\n" +
                "Content-Length: " + body.Length + "\r\n" +
                "Connection: close\r\n\r\n";
            byte[] hb = Encoding.ASCII.GetBytes(head);
            stream.Write(hb, 0, hb.Length);
            stream.Write(body, 0, body.Length);
            stream.Flush();
        }

        private static string StatusText(int code)
        {
            switch (code)
            {
                case 200: return "OK";
                case 206: return "Partial Content";
                case 400: return "Bad Request";
                case 401: return "Unauthorized";
                case 403: return "Forbidden";
                case 404: return "Not Found";
                case 405: return "Method Not Allowed";
                case 503: return "Service Unavailable";
                default: return "OK";
            }
        }

        private static ParsedHttpRequest ReadHttpRequest(Stream stream)
        {
            using (MemoryStream headerBuf = new MemoryStream())
            {
                byte[] tmp = new byte[4096];
                int headerEnd = -1;

                while (headerBuf.Length < 65536)
                {
                    int n = stream.Read(tmp, 0, tmp.Length);
                    if (n <= 0) break;
                    headerBuf.Write(tmp, 0, n);
                    byte[] cur = headerBuf.GetBuffer();
                    int len = (int)headerBuf.Length;
                    for (int i = 0; i <= len - 4; i++)
                    {
                        if (cur[i] == 13 && cur[i + 1] == 10 && cur[i + 2] == 13 && cur[i + 3] == 10)
                        {
                            headerEnd = i;
                            break;
                        }
                    }
                    if (headerEnd >= 0) break;
                }

                if (headerEnd < 0) return null;

                byte[] all = headerBuf.ToArray();
                string headerText = Encoding.ASCII.GetString(all, 0, headerEnd);
                string[] lines = headerText.Split(new string[] { "\r\n" }, StringSplitOptions.None);
                if (lines.Length == 0) return null;

                string[] parts = lines[0].Split(' ');
                if (parts.Length < 2) return null;

                ParsedHttpRequest req = new ParsedHttpRequest();
                req.Method = parts[0].Trim().ToUpperInvariant();
                req.RawUrl = parts[1].Trim();
                req.Headers = new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase);
                req.Query = new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase);

                for (int i = 1; i < lines.Length; i++)
                {
                    int idx = lines[i].IndexOf(':');
                    if (idx > 0)
                    {
                        string hk = lines[i].Substring(0, idx).Trim();
                        string hv = lines[i].Substring(idx + 1).Trim();
                        req.Headers[hk] = hv;
                    }
                }

                int qIdx = req.RawUrl.IndexOf('?');
                string rawPath = qIdx >= 0 ? req.RawUrl.Substring(0, qIdx) : req.RawUrl;
                string rawQuery = qIdx >= 0 ? req.RawUrl.Substring(qIdx + 1) : "";
                try { req.PathName = Uri.UnescapeDataString(rawPath); }
                catch { req.PathName = rawPath; }

                if (!string.IsNullOrEmpty(rawQuery))
                {
                    string[] pairs = rawQuery.Split('&');
                    foreach (string pair in pairs)
                    {
                        if (string.IsNullOrEmpty(pair)) continue;
                        int eq = pair.IndexOf('=');
                        string k = eq >= 0 ? pair.Substring(0, eq) : pair;
                        string v = eq >= 0 ? pair.Substring(eq + 1) : "";
                        try
                        {
                            k = Uri.UnescapeDataString(k.Replace('+', ' '));
                            v = Uri.UnescapeDataString(v.Replace('+', ' '));
                        }
                        catch { }
                        req.Query[k] = v;
                    }
                }

                int contentLength = 0;
                string clStr;
                if (req.Headers.TryGetValue("content-length", out clStr))
                {
                    int.TryParse(clStr, out contentLength);
                }
                int maxBodyBytes = (req.PathName.Equals("/api/db/import-pptx", StringComparison.OrdinalIgnoreCase) ||
                                    req.PathName.Equals("/api/db/merge-local", StringComparison.OrdinalIgnoreCase))
                    ? (192 * 1024 * 1024)
                    : (32 * 1024 * 1024);
                if (contentLength > maxBodyBytes) contentLength = maxBodyBytes;

                if (contentLength > 0)
                {
                    byte[] body = new byte[contentLength];
                    int bodyOffsetInAll = headerEnd + 4;
                    int already = Math.Min(contentLength, all.Length - bodyOffsetInAll);
                    if (already > 0)
                        Buffer.BlockCopy(all, bodyOffsetInAll, body, 0, already);

                    int readTotal = already;
                    while (readTotal < contentLength)
                    {
                        int n = stream.Read(body, readTotal, contentLength - readTotal);
                        if (n <= 0) break;
                        readTotal += n;
                    }
                    req.BodyBytes = body;
                }
                else
                {
                    req.BodyBytes = new byte[0];
                }

                return req;
            }
        }
    }

    public static class OfflineQrGenerator
    {
        private static readonly int[] Exp = new int[512];
        private static readonly int[] Log = new int[256];

        private class QrSpec
        {
            public int Size;
            public int Cap;
            public int DataBytes;
            public int EcBytes;
            public int Blocks;
            public int[] Align;
            public QrSpec(int size, int cap, int dataBytes, int ecBytes, int blocks, int[] align)
            {
                Size = size; Cap = cap; DataBytes = dataBytes; EcBytes = ecBytes; Blocks = blocks; Align = align;
            }
        }

        private static readonly QrSpec[] Specs = new QrSpec[]
        {
            null,
            new QrSpec(21, 17, 19, 7, 1, new int[0]),
            new QrSpec(25, 32, 34, 10, 1, new int[] { 6, 18 }),
            new QrSpec(29, 53, 55, 15, 1, new int[] { 6, 22 }),
            new QrSpec(33, 78, 80, 20, 1, new int[] { 6, 26 }),
            new QrSpec(37, 106, 108, 26, 1, new int[] { 6, 30 }),
            new QrSpec(41, 134, 136, 18, 2, new int[] { 6, 34 })
        };

        static OfflineQrGenerator()
        {
            int x = 1;
            for (int i = 0; i < 255; i++)
            {
                Exp[i] = x;
                Exp[i + 255] = x;
                Log[x] = i;
                x = (x << 1) ^ ((x & 128) != 0 ? 0x11d : 0);
            }
        }

        private static int GfMul(int a, int b)
        {
            if (a == 0 || b == 0) return 0;
            return Exp[Log[a] + Log[b]];
        }

        private static int[] RsGenPoly(int ecLen)
        {
            int[] poly = new int[] { 1 };
            for (int i = 0; i < ecLen; i++)
            {
                int[] next = new int[poly.Length + 1];
                int root = Exp[i];
                for (int j = 0; j < poly.Length; j++)
                {
                    next[j] ^= poly[j];
                    next[j + 1] ^= GfMul(poly[j], root);
                }
                poly = next;
            }
            return poly;
        }

        private static int[] RsRemainder(int[] data, int ecLen)
        {
            int[] gen = RsGenPoly(ecLen);
            int[] rem = new int[data.Length + ecLen];
            Array.Copy(data, rem, data.Length);
            for (int i = 0; i < data.Length; i++)
            {
                int factor = rem[i];
                if (factor != 0)
                {
                    for (int j = 0; j < gen.Length; j++)
                    {
                        rem[i + j] ^= GfMul(gen[j], factor);
                    }
                }
            }
            int[] ec = new int[ecLen];
            Array.Copy(rem, data.Length, ec, 0, ecLen);
            return ec;
        }

        private static int[] EncodeDataBits(string text, out QrSpec outSpec)
        {
            byte[] utf8 = Encoding.UTF8.GetBytes(text ?? "");
            int ver = 1;
            while (ver < Specs.Length && utf8.Length > Specs[ver].Cap) ver++;
            if (ver >= Specs.Length) ver = Specs.Length - 1;
            QrSpec spec = Specs[ver];
            outSpec = spec;

            int payLen = Math.Min(utf8.Length, spec.capCompat());
            List<int> bits = new List<int>();
            PushBits(bits, 4, 4); // Modo Byte (0100)
            PushBits(bits, payLen, 8);
            for (int i = 0; i < payLen; i++) PushBits(bits, utf8[i], 8);

            int maxBits = spec.DataBytes * 8;
            int term = Math.Min(4, maxBits - bits.Count);
            PushBits(bits, 0, term);
            while (bits.Count % 8 != 0) bits.Add(0);

            List<int> codewords = new List<int>();
            for (int p = 0; p < bits.Count; p += 8)
            {
                int bv = 0;
                for (int q = 0; q < 8; q++) bv = (bv << 1) | bits[p + q];
                codewords.Add(bv);
            }
            int padIdx = 0;
            while (codewords.Count < spec.DataBytes)
            {
                codewords.Add((padIdx % 2 == 0) ? 0xec : 0x11);
                padIdx++;
            }

            int dataPerBlock = spec.DataBytes / spec.Blocks;
            List<int[]> dataBlocks = new List<int[]>();
            List<int[]> ecBlocks = new List<int[]>();
            int offset = 0;
            for (int b = 0; b < spec.Blocks; b++)
            {
                int[] blk = new int[dataPerBlock];
                codewords.CopyTo(offset, blk, 0, dataPerBlock);
                offset += dataPerBlock;
                dataBlocks.Add(blk);
                ecBlocks.Add(RsRemainder(blk, spec.EcBytes));
            }

            List<int> finalBytes = new List<int>();
            for (int cIdx = 0; cIdx < dataPerBlock; cIdx++)
                for (int bIdx = 0; bIdx < spec.Blocks; bIdx++) finalBytes.Add(dataBlocks[bIdx][cIdx]);
            for (int eIdx = 0; eIdx < spec.EcBytes; eIdx++)
                for (int bIdx = 0; bIdx < spec.Blocks; bIdx++) finalBytes.Add(ecBlocks[bIdx][eIdx]);

            List<int> finalBits = new List<int>(finalBytes.Count * 8);
            for (int f = 0; f < finalBytes.Count; f++)
                for (int bit = 7; bit >= 0; bit--) finalBits.Add((finalBytes[f] >> bit) & 1);
            return finalBits.ToArray();
        }

        private static void SetFunc(int[,] mat, bool[,] isFunc, int n, int r, int c, bool val)
        {
            if (r < 0 || r >= n || c < 0 || c >= n) return;
            mat[r, c] = val ? 1 : 0;
            isFunc[r, c] = true;
        }

        private static void DrawFinder(int[,] mat, bool[,] isFunc, int n, int top, int left)
        {
            for (int dr = -1; dr <= 7; dr++)
            {
                for (int dc = -1; dc <= 7; dc++)
                {
                    int rr = top + dr, cc = left + dc;
                    if (rr < 0 || rr >= n || cc < 0 || cc >= n) continue;
                    bool inBox = dr >= 0 && dr <= 6 && dc >= 0 && dc <= 6;
                    bool dark = inBox && (dr == 0 || dr == 6 || dc == 0 || dc == 6 || (dr >= 2 && dr <= 4 && dc >= 2 && dc <= 4));
                    SetFunc(mat, isFunc, n, rr, cc, dark);
                }
            }
        }

        private static void CreateBaseGrid(QrSpec spec, out int[,] mat, out bool[,] isFunc)
        {
            int n = spec.Size;
            mat = new int[n, n];
            isFunc = new bool[n, n];

            DrawFinder(mat, isFunc, n, 0, 0);
            DrawFinder(mat, isFunc, n, 0, n - 7);
            DrawFinder(mat, isFunc, n, n - 7, 0);

            if (spec.Align.Length >= 2)
            {
                int aPos = spec.Align[spec.Align.Length - 1];
                for (int dr = -2; dr <= 2; dr++)
                    for (int dc = -2; dc <= 2; dc++)
                        SetFunc(mat, isFunc, n, aPos + dr, aPos + dc, Math.Max(Math.Abs(dr), Math.Abs(dc)) != 1);
            }

            for (int i = 8; i < n - 8; i++)
            {
                SetFunc(mat, isFunc, n, 6, i, i % 2 == 0);
                SetFunc(mat, isFunc, n, i, 6, i % 2 == 0);
            }

            SetFunc(mat, isFunc, n, n - 8, 8, true);
            for (int k = 0; k < 9; k++)
            {
                if (k != 6) { isFunc[8, k] = true; isFunc[k, 8] = true; }
            }
            for (int m = 0; m < 8; m++)
            {
                isFunc[8, n - 1 - m] = true;
                isFunc[n - 1 - m, 8] = true;
            }
        }

        private static int ComputeFormatBits(int maskIdx)
        {
            int data = (1 << 3) | maskIdx;
            int rem = data << 10;
            for (int i = 4; i >= 0; i--)
                if (((rem >> (i + 10)) & 1) != 0) rem ^= (0x537 << i);
            return ((data << 10) | rem) ^ 0x5412;
        }

        private static int[,] ApplyFormatAndMask(int n, int[,] baseMat, bool[,] isFunc, int[] bits, int maskIdx)
        {
            int[,] mat = (int[,])baseMat.Clone();
            int bitIdx = 0;
            for (int right = n - 1; right >= 1; right -= 2)
            {
                if (right == 6) right = 5;
                for (int step = 0; step < n; step++)
                {
                    bool upward = (((right + 1) & 2) == 0);
                    int r = upward ? (n - 1 - step) : step;
                    for (int cOff = 0; cOff < 2; cOff++)
                    {
                        int c = right - cOff;
                        if (!isFunc[r, c])
                        {
                            int rawBit = (bitIdx < bits.Length) ? bits[bitIdx++] : 0;
                            bool flip;
                            if (maskIdx == 0) flip = ((r + c) % 2 == 0);
                            else if (maskIdx == 1) flip = (r % 2 == 0);
                            else if (maskIdx == 2) flip = (c % 3 == 0);
                            else if (maskIdx == 3) flip = ((r + c) % 3 == 0);
                            else if (maskIdx == 4) flip = (((r / 2) + (c / 3)) % 2 == 0);
                            else if (maskIdx == 5) flip = (((r * c) % 2) + ((r * c) % 3) == 0);
                            else if (maskIdx == 6) flip = ((((r * c) % 2) + ((r * c) % 3)) % 2 == 0);
                            else flip = ((((r + c) % 2) + ((r * c) % 3)) % 2 == 0);
                            mat[r, c] = rawBit ^ (flip ? 1 : 0);
                        }
                    }
                }
            }

            int fmt = ComputeFormatBits(maskIdx);
            for (int i = 0; i <= 5; i++) mat[8, i] = (fmt >> (14 - i)) & 1;
            mat[8, 7] = (fmt >> 8) & 1;
            mat[8, 8] = (fmt >> 7) & 1;
            mat[7, 8] = (fmt >> 6) & 1;
            for (int j = 9; j <= 14; j++) mat[14 - j, 8] = (fmt >> (14 - j)) & 1;
            for (int b = 0; b < 8; b++) mat[8, n - 1 - b] = (fmt >> b) & 1;
            for (int b2 = 0; b2 < 7; b2++) mat[n - 1 - b2, 8] = (fmt >> (14 - b2)) & 1;
            mat[n - 8, 8] = 1;
            return mat;
        }

        private static int ScorePenalty(int n, int[,] mat)
        {
            int penalty = 0;
            for (int r = 0; r < n; r++)
            {
                int run = 1;
                for (int c = 1; c < n; c++)
                {
                    if (mat[r, c] == mat[r, c - 1]) { run++; if (run == 5) penalty += 3; else if (run > 5) penalty++; }
                    else run = 1;
                }
            }
            for (int c = 0; c < n; c++)
            {
                int run = 1;
                for (int r = 1; r < n; r++)
                {
                    if (mat[r, c] == mat[r - 1, c]) { run++; if (run == 5) penalty += 3; else if (run > 5) penalty++; }
                    else run = 1;
                }
            }
            for (int r = 0; r < n - 1; r++)
                for (int c = 0; c < n - 1; c++)
                {
                    int sum = mat[r, c] + mat[r, c + 1] + mat[r + 1, c] + mat[r + 1, c + 1];
                    if (sum == 0 || sum == 4) penalty += 3;
                }
            return penalty;
        }

        public static int[,] GenerateMatrix(string text)
        {
            QrSpec spec;
            int[] bits = EncodeDataBits(text, out spec);
            int[,] baseMat;
            bool[,] isFunc;
            CreateBaseGrid(spec, out baseMat, out isFunc);
            int[,] bestMat = null;
            int bestScore = int.MaxValue;
            for (int m = 0; m < 8; m++)
            {
                int[,] cand = ApplyFormatAndMask(spec.Size, baseMat, isFunc, bits, m);
                int s = ScorePenalty(spec.Size, cand);
                if (s < bestScore) { bestScore = s; bestMat = cand; }
            }
            return bestMat;
        }

        public static Bitmap RenderBitmap(string text, int targetSize)
        {
            int[,] mat = GenerateMatrix(text);
            int n = mat.GetLength(0);
            int quiet = 4;
            int totalMods = n + quiet * 2;
            int modSize = Math.Max(3, targetSize / totalMods);
            int realPx = totalMods * modSize;

            Bitmap bmp = new Bitmap(realPx, realPx, System.Drawing.Imaging.PixelFormat.Format24bppRgb);
            using (Graphics g = Graphics.FromImage(bmp))
            {
                g.Clear(Color.White);
                for (int r = 0; r < n; r++)
                {
                    for (int c = 0; c < n; c++)
                    {
                        if (mat[r, c] != 0)
                            g.FillRectangle(Brushes.Black, (c + quiet) * modSize, (r + quiet) * modSize, modSize, modSize);
                    }
                }
            }
            return bmp;
        }

        private static void PushBits(List<int> bits, int val, int len)
        {
            for (int b = len - 1; b >= 0; b--) bits.Add((val >> b) & 1);
        }

        private static int capCompat(this QrSpec spec) { return spec.Cap; }
    }

    public static class DesktopWindowManager
    {
        private const int GWL_STYLE = -16;
        private const int WS_CAPTION = 0x00C00000;
        private const int WS_THICKFRAME = 0x00040000;
        private const int WS_MINIMIZEBOX = 0x00020000;
        private const int WS_MAXIMIZEBOX = 0x00010000;
        private const uint SWP_NOZORDER = 0x0004;
        private const uint SWP_NOACTIVATE = 0x0010;
        private const uint SWP_FRAMECHANGED = 0x0020;
        private const uint SWP_SHOWWINDOW = 0x0040;
        private const int SW_RESTORE = 9;
        private const uint WM_CLOSE = 0x0010;

        [StructLayout(LayoutKind.Sequential)]
        public struct RECT
        {
            public int Left;
            public int Top;
            public int Right;
            public int Bottom;
        }

        private delegate bool EnumWindowsProc(IntPtr hWnd, IntPtr lParam);

        [DllImport("user32.dll")]
        private static extern bool EnumWindows(EnumWindowsProc lpEnumFunc, IntPtr lParam);

        [DllImport("user32.dll")]
        private static extern bool IsWindowVisible(IntPtr hWnd);

        [DllImport("user32.dll")]
        [return: MarshalAs(UnmanagedType.Bool)]
        public static extern bool IsWindow(IntPtr hWnd);

        [DllImport("user32.dll", CharSet = CharSet.Unicode)]
        private static extern int GetWindowText(IntPtr hWnd, StringBuilder lpString, int nMaxCount);

        [DllImport("user32.dll")]
        private static extern bool GetWindowRect(IntPtr hWnd, out RECT lpRect);

        [DllImport("user32.dll")]
        private static extern bool ShowWindow(IntPtr hWnd, int nCmdShow);

        [DllImport("user32.dll")]
        private static extern bool SetWindowPos(IntPtr hWnd, IntPtr hWndInsertAfter, int X, int Y, int cx, int cy, uint uFlags);

        [DllImport("user32.dll")]
        private static extern int GetWindowLong(IntPtr hWnd, int nIndex);

        [DllImport("user32.dll")]
        private static extern int SetWindowLong(IntPtr hWnd, int nIndex, int dwNewLong);

        [DllImport("user32.dll")]
        private static extern bool PostMessage(IntPtr hWnd, uint Msg, IntPtr wParam, IntPtr lParam);

        [DllImport("user32.dll")]
        private static extern bool SetForegroundWindow(IntPtr hWnd);

        public static string GetWebProfileDir()
        {
            return Path.Combine(
                Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),
                "ProjecaoICM",
                "WebProfile");
        }

        private static int ParseDisplayNumber(string deviceName)
        {
            if (string.IsNullOrEmpty(deviceName)) return 999;
            Match m = Regex.Match(deviceName, @"(\d+)$");
            int val;
            if (m.Success && int.TryParse(m.Groups[1].Value, out val)) return val;
            return 999;
        }

        public static Screen[] GetOrderedScreens()
        {
            try
            {
                Screen[] raw = Screen.AllScreens ?? new Screen[0];
                Array.Sort(raw, delegate(Screen a, Screen b) {
                    int na = ParseDisplayNumber(a.DeviceName);
                    int nb = ParseDisplayNumber(b.DeviceName);
                    if (na != nb) return na.CompareTo(nb);
                    return string.Compare(a.DeviceName ?? "", b.DeviceName ?? "", StringComparison.OrdinalIgnoreCase);
                });
                return raw;
            }
            catch
            {
                return new Screen[0];
            }
        }

        public static List<IntPtr> FindWindowsByTitleContains(params string[] patterns)
        {
            List<IntPtr> found = new List<IntPtr>();
            if (patterns == null || patterns.Length == 0) return found;
            try
            {
                EnumWindows(delegate(IntPtr hWnd, IntPtr lParam) {
                    if (!IsWindowVisible(hWnd)) return true;
                    StringBuilder sb = new StringBuilder(256);
                    int len = GetWindowText(hWnd, sb, sb.Capacity);
                    if (len <= 0) return true;
                    string title = sb.ToString();
                    for (int i = 0; i < patterns.Length; i++)
                    {
                        if (!string.IsNullOrEmpty(patterns[i]) &&
                            title.IndexOf(patterns[i], StringComparison.OrdinalIgnoreCase) >= 0)
                        {
                            found.Add(hWnd);
                            break;
                        }
                    }
                    return true;
                }, IntPtr.Zero);
            }
            catch { }
            return found;
        }

        public static IntPtr FindPainelWindow()
        {
            List<IntPtr> list = FindWindowsByTitleContains("Painel - Projeção ICM");
            return list.Count > 0 ? list[0] : IntPtr.Zero;
        }

        public static IntPtr FindTelaoWindow()
        {
            List<IntPtr> list = FindWindowsByTitleContains("View - Projection HTML5", "Telão - Projeção ICM");
            return list.Count > 0 ? list[0] : IntPtr.Zero;
        }

        public static void FocusWindow(IntPtr hWnd)
        {
            if (hWnd == IntPtr.Zero || !IsWindow(hWnd)) return;
            try
            {
                ShowWindow(hWnd, SW_RESTORE);
                SetForegroundWindow(hWnd);
            }
            catch { }
        }

        public static bool IsWindowCoveringBounds(IntPtr hWnd, Rectangle bounds)
        {
            if (hWnd == IntPtr.Zero || !IsWindow(hWnd)) return false;
            RECT r;
            if (!GetWindowRect(hWnd, out r)) return false;
            int w = r.Right - r.Left;
            int h = r.Bottom - r.Top;
            return Math.Abs(r.Left - bounds.Left) <= 8 &&
                   Math.Abs(r.Top - bounds.Top) <= 8 &&
                   Math.Abs(w - bounds.Width) <= 16 &&
                   Math.Abs(h - bounds.Height) <= 16;
        }

        public static bool MoveTelaoToScreenAndFullscreen(IntPtr hWnd, Screen targetScreen)
        {
            if (hWnd == IntPtr.Zero || !IsWindow(hWnd) || targetScreen == null) return false;
            Rectangle b = targetScreen.Bounds;
            if (IsWindowCoveringBounds(hWnd, b)) return false;

            try
            {
                ShowWindow(hWnd, SW_RESTORE);
                int style = GetWindowLong(hWnd, GWL_STYLE);
                int borderless = style & ~(WS_CAPTION | WS_THICKFRAME | WS_MINIMIZEBOX | WS_MAXIMIZEBOX);
                if (borderless != style)
                {
                    SetWindowLong(hWnd, GWL_STYLE, borderless);
                }
                SetWindowPos(
                    hWnd,
                    IntPtr.Zero,
                    b.X,
                    b.Y,
                    b.Width,
                    b.Height,
                    SWP_FRAMECHANGED | SWP_NOZORDER | SWP_NOACTIVATE | SWP_SHOWWINDOW);
                return true;
            }
            catch
            {
                return false;
            }
        }

        public static void CloseAllAppWebViews()
        {
            try
            {
                List<IntPtr> windows = FindWindowsByTitleContains(
                    "Painel - Projeção ICM",
                    "View - Projection HTML5",
                    "Telão - Projeção ICM",
                    "OBS Lower Thirds");
                for (int i = 0; i < windows.Count; i++)
                {
                    try { PostMessage(windows[i], WM_CLOSE, IntPtr.Zero, IntPtr.Zero); } catch { }
                }
                if (windows.Count > 0)
                {
                    Thread.Sleep(250);
                }
            }
            catch { }
        }
    }

    public class MainForm : Form
    {
        private readonly ProjectionHttpServer _server;
        private readonly string _webRoot;
        private readonly IContainer _components = new Container();
        private readonly NotifyIcon _trayIcon;
        private readonly Label _lblStatus;
        private readonly Label _lblWifiCount;
        private readonly Label _lblPin;
        private readonly TextBox _txtPanelUrl;
        private readonly TextBox _txtWifiUrl;
        private readonly TextBox _txtObsUrl;
        private readonly Button _btnTogglePin;
        private readonly NumericUpDown _numPort;
        private readonly Button _btnApplyPort;
        private readonly PictureBox _picQr;
        private PictureBox _picLogo;
        private readonly ComboBox _cmbIps;
        private readonly ComboBox _cmbTelaoScreen;
        private readonly Button _btnMoveTelaoNow;
        private readonly Label _lblTelaoScreenStatus;
        private readonly Label _lblUpdateStatus;
        private readonly Button _btnCheckUpdate;
        private readonly Button _btnApplyUpdate;
        private readonly Button _btnLocalDbMerge;
        private readonly CheckBox _chkUpdApp;
        private readonly CheckBox _chkUpdCol;
        private readonly CheckBox _chkUpdCiasAnim;
        private readonly CheckBox _chkUpdCiasSem;
        private readonly CheckBox _chkUpdUser;
        private string _currentWifiUrl;
        private string _lastQrUrl;
        private bool _updatingIps;
        private bool _updatingScreensCombo;
        private System.Windows.Forms.Timer _trayPromoteTimer;
        private int _trayPromoteAttempts;
        private System.Windows.Forms.Timer _desktopWatchdogTimer;
        private IntPtr _painelHwnd = IntPtr.Zero;
        private bool _painelEverSeen = false;
        private bool _hostSseEverConnected = false;
        private int _painelMissingTicks = 0;
        private int _lastKnownScreenCount = -1;
        private volatile bool _isShuttingDown = false;
        private EventHandler _displayChangedHandler;

        [DllImport("user32.dll", CharSet = CharSet.Auto)]
        private static extern uint RegisterWindowMessage(string lpString);
        private static readonly uint WM_TASKBARCREATED = RegisterWindowMessage("TaskbarCreated");

        public MainForm(ProjectionHttpServer server, string webRoot, Icon appIcon, Icon trayIconImg)
        {
            _server = server;
            _webRoot = webRoot;
            AppBuildInfo bi = BuildInfoResolver.GetBuildInfo(_webRoot);

            this.Text = "Projeção ICM v" + bi.Version + " (" + bi.Commit + ")";
            this.Icon = appIcon;
            this.ShowInTaskbar = true;
            this.FormBorderStyle = FormBorderStyle.FixedSingle;
            this.MaximizeBox = false;
            this.AutoScaleMode = AutoScaleMode.Dpi;
            this.StartPosition = FormStartPosition.CenterScreen;
            this.ClientSize = new Size(768, 594);
            this.BackColor = Color.FromArgb(14, 24, 48);
            this.ForeColor = Color.White;
            this.Font = new Font("Segoe UI", 9.5f);

            // Cabeçalho com Logo Oficial da ICM + Controle de Porta HTTP
            Panel header = new Panel();
            header.Dock = DockStyle.Top;
            header.Height = 76;
            header.BackColor = Color.FromArgb(9, 18, 38);

            PictureBox picLogo = new PictureBox();
            _picLogo = picLogo;
            picLogo.Size = new Size(52, 52);
            picLogo.Location = new Point(16, 12);
            picLogo.SizeMode = PictureBoxSizeMode.Zoom;
            if (appIcon != null) picLogo.Image = appIcon.ToBitmap();

            Label lblTitle = new Label();
            lblTitle.Text = string.Format("Projeção ICM HTML5  v{0}  •  commit {1}", bi.Version, bi.Commit);
            lblTitle.Font = new Font("Segoe UI", 13.5f, FontStyle.Bold);
            lblTitle.ForeColor = Color.FromArgb(251, 191, 36);
            lblTitle.AutoSize = true;
            lblTitle.Location = new Point(80, 14);

            _lblStatus = new Label();
            _lblStatus.Text = string.Format("● Servidor local ativo na porta {0}", _server.Port);
            _lblStatus.Font = new Font("Segoe UI", 9.5f, FontStyle.Bold);
            _lblStatus.ForeColor = Color.FromArgb(52, 211, 153);
            _lblStatus.AutoSize = true;
            _lblStatus.Location = new Point(82, 42);

            Label lblPortCaption = new Label();
            lblPortCaption.Text = "Porta:";
            lblPortCaption.Font = new Font("Segoe UI", 9f, FontStyle.Bold);
            lblPortCaption.ForeColor = Color.FromArgb(203, 213, 225);
            lblPortCaption.AutoSize = true;
            lblPortCaption.Location = new Point(536, 27);

            _numPort = new NumericUpDown();
            _numPort.Minimum = 1024;
            _numPort.Maximum = 65535;
            _numPort.Value = (_server.Port >= 1024 && _server.Port <= 65535) ? _server.Port : 3000;
            _numPort.Location = new Point(584, 24);
            _numPort.Size = new Size(74, 26);
            _numPort.BackColor = Color.FromArgb(30, 41, 59);
            _numPort.ForeColor = Color.White;

            _btnApplyPort = MakeButton("Aplicar", 664, 23, 86, 28, Color.FromArgb(37, 99, 235));
            _btnApplyPort.Click += delegate { ApplyPortChange(); };

            header.Controls.AddRange(new Control[] { picLogo, lblTitle, _lblStatus, lblPortCaption, _numPort, _btnApplyPort });
            this.Controls.Add(header);

            // Área Principal
            int y = 92;
            Label l1 = MakeSectionLabel("Painel do Operador:", 18, y);
            _txtPanelUrl = MakeUrlBox(string.Format("http://localhost:{0}/index.html", _server.Port), 18, y + 22, 372);
            Button btnOpenPanel = MakeButton("Abrir Painel", 398, y + 20, 114, 28, Color.FromArgb(37, 99, 235));
            btnOpenPanel.Click += delegate { LaunchBrowser(_txtPanelUrl.Text); };
            this.Controls.AddRange(new Control[] { l1, _txtPanelUrl, btnOpenPanel });

            y += 64;
            Label l2 = MakeSectionLabel("Saída OBS Studio (Navegador 1920x1080):", 18, y);
            _txtObsUrl = MakeUrlBox(string.Format("http://localhost:{0}/obs.html", _server.Port), 18, y + 22, 372);
            Button btnCopyObs = MakeButton("Copiar OBS", 398, y + 20, 114, 28, Color.FromArgb(8, 145, 178));
            btnCopyObs.Click += delegate {
                Clipboard.SetText(_txtObsUrl.Text);
                btnCopyObs.Text = "Copiado!";
                System.Windows.Forms.Timer t = new System.Windows.Forms.Timer();
                t.Interval = 1500;
                t.Tick += delegate { btnCopyObs.Text = "Copiar OBS"; t.Stop(); t.Dispose(); };
                t.Start();
            };
            this.Controls.AddRange(new Control[] { l2, _txtObsUrl, btnCopyObs });

            y += 64;
            Label l3 = MakeSectionLabel("Controle Remoto pelo Celular (Wi-Fi):", 18, y);
            _txtWifiUrl = MakeUrlBox("", 18, y + 22, 372);
            Button btnCopyWifi = MakeButton("Copiar Link", 398, y + 20, 114, 28, Color.FromArgb(16, 185, 129));
            btnCopyWifi.Click += delegate {
                Clipboard.SetText(_txtWifiUrl.Text);
                btnCopyWifi.Text = "Copiado!";
                System.Windows.Forms.Timer t = new System.Windows.Forms.Timer();
                t.Interval = 1500;
                t.Tick += delegate { btnCopyWifi.Text = "Copiar Link"; t.Stop(); t.Dispose(); };
                t.Start();
            };
            this.Controls.AddRange(new Control[] { l3, _txtWifiUrl, btnCopyWifi });

            y += 64;
            Panel pinPanel = new Panel();
            pinPanel.Location = new Point(18, y);
            pinPanel.Size = new Size(494, 54);
            pinPanel.BackColor = Color.FromArgb(24, 38, 72);

            _lblPin = new Label();
            _lblPin.Font = new Font("Segoe UI", 11.5f, FontStyle.Bold);
            _lblPin.ForeColor = Color.FromArgb(251, 191, 36);
            _lblPin.AutoSize = true;
            _lblPin.Location = new Point(12, 7);

            _lblWifiCount = new Label();
            _lblWifiCount.Font = new Font("Segoe UI", 8.8f);
            _lblWifiCount.ForeColor = Color.FromArgb(203, 213, 225);
            _lblWifiCount.AutoSize = true;
            _lblWifiCount.Location = new Point(14, 31);

            Button btnNewPin = MakeButton("Novo PIN", 280, 12, 98, 30, Color.FromArgb(71, 85, 105));
            btnNewPin.Click += delegate { _server.RegeneratePin(); };

            _btnTogglePin = MakeButton("Desativar PIN", 384, 12, 102, 30, Color.FromArgb(71, 85, 105));
            _btnTogglePin.Click += delegate { _server.SetPinEnabled(!_server.PinEnabled); };

            pinPanel.Controls.AddRange(new Control[] { _lblPin, _lblWifiCount, btnNewPin, _btnTogglePin });
            this.Controls.Add(pinPanel);

            // Rodapé de ações
            y += 72;
            Button btnTelao = MakeButton("Abrir Telão", 18, y, 114, 36, Color.FromArgb(59, 130, 246));
            btnTelao.Click += delegate { OpenOrFocusTelao(); };

            Button btnFolder = MakeButton("Pasta Sistema", 140, y, 122, 36, Color.FromArgb(51, 65, 85));
            btnFolder.Click += delegate {
                try { Process.Start("explorer.exe", _webRoot); } catch { }
            };

            Button btnHideTray = MakeButton("Bandeja", 270, y, 116, 36, Color.FromArgb(71, 85, 105));
            btnHideTray.Click += delegate { HideToTray(); };

            Button btnClose = MakeButton("Encerrar", 394, y, 118, 36, Color.FromArgb(185, 28, 28));
            btnClose.Click += delegate { ShutdownEntireSystem(); };

            this.Controls.AddRange(new Control[] { btnTelao, btnFolder, btnHideTray, btnClose });

            // Painel direito dedicado ao QR Code Wi-Fi (dimensões ajustadas para texto sem truncamento)
            Panel qrCard = new Panel();
            qrCard.Location = new Point(528, 86);
            qrCard.Size = new Size(222, 326);
            qrCard.BackColor = Color.FromArgb(24, 38, 72);

            Label lblQrTitle = new Label();
            lblQrTitle.Text = "QR Code Wi-Fi (Celular)";
            lblQrTitle.Location = new Point(0, 6);
            lblQrTitle.Size = new Size(222, 22);
            lblQrTitle.TextAlign = ContentAlignment.MiddleCenter;
            lblQrTitle.ForeColor = Color.FromArgb(251, 191, 36);
            lblQrTitle.Font = new Font("Segoe UI", 9.8f, FontStyle.Bold);

            Panel qrWrap = new Panel();
            qrWrap.Location = new Point(16, 30);
            qrWrap.Size = new Size(190, 190);
            qrWrap.BackColor = Color.White;

            _picQr = new PictureBox();
            _picQr.Dock = DockStyle.Fill;
            _picQr.SizeMode = PictureBoxSizeMode.CenterImage;
            _picQr.BackColor = Color.White;
            qrWrap.Controls.Add(_picQr);

            _cmbIps = new ComboBox();
            _cmbIps.Location = new Point(16, 226);
            _cmbIps.Size = new Size(190, 26);
            _cmbIps.DropDownStyle = ComboBoxStyle.DropDownList;
            _cmbIps.BackColor = Color.FromArgb(30, 41, 59);
            _cmbIps.ForeColor = Color.White;
            _cmbIps.FlatStyle = FlatStyle.Flat;
            _cmbIps.SelectedIndexChanged += delegate {
                if (!_updatingIps) RefreshStatusUi();
            };

            Label lblQrHint = new Label();
            lblQrHint.Text = "Conecte o celular na mesma rede Wi-Fi e aponte a câmera para controlar.";
            lblQrHint.Location = new Point(8, 256);
            lblQrHint.Size = new Size(206, 60);
            lblQrHint.TextAlign = ContentAlignment.TopCenter;
            lblQrHint.ForeColor = Color.FromArgb(203, 213, 225);
            lblQrHint.Font = new Font("Segoe UI", 8.0f);

            qrCard.Controls.AddRange(new Control[] { lblQrTitle, qrWrap, _cmbIps, lblQrHint });
            this.Controls.Add(qrCard);

            // Faixa intermediária: Fixação automática do Telão em monitor específico do Windows
            Panel telaoScreenPanel = new Panel();
            telaoScreenPanel.Location = new Point(18, 418);
            telaoScreenPanel.Size = new Size(732, 42);
            telaoScreenPanel.BackColor = Color.FromArgb(24, 38, 72);

            Label lblTelaoCap = new Label();
            lblTelaoCap.Text = "Monitor fixo do Telão:";
            lblTelaoCap.Location = new Point(12, 11);
            lblTelaoCap.Size = new Size(142, 20);
            lblTelaoCap.ForeColor = Color.FromArgb(251, 191, 36);
            lblTelaoCap.Font = new Font("Segoe UI", 8.8f, FontStyle.Bold);

            _cmbTelaoScreen = new ComboBox();
            _cmbTelaoScreen.Location = new Point(156, 8);
            _cmbTelaoScreen.Size = new Size(236, 26);
            _cmbTelaoScreen.DropDownStyle = ComboBoxStyle.DropDownList;
            _cmbTelaoScreen.BackColor = Color.FromArgb(30, 41, 59);
            _cmbTelaoScreen.ForeColor = Color.White;
            _cmbTelaoScreen.FlatStyle = FlatStyle.Flat;
            _cmbTelaoScreen.SelectedIndexChanged += delegate {
                if (_updatingScreensCombo || _isShuttingDown || this.IsDisposed) return;
                try
                {
                    int chosen = _cmbTelaoScreen.SelectedIndex;
                    if (chosen < 0) return;
                    _server.TelaoScreenNumber = chosen;
                    if (_server.Logger != null) _server.Logger.Info("SCREEN", "Monitor fixo do Telão alterado na janela desktop", "tela=" + chosen);
                    ApplyFixedScreenPlacement(true);
                }
                catch (Exception ex)
                {
                    if (_server != null && _server.Logger != null) _server.Logger.Error("SCREEN", "Erro ao selecionar monitor na lista suspensa", ex.ToString());
                }
            };

            _btnMoveTelaoNow = MakeButton("Posicionar Agora", 400, 7, 134, 28, Color.FromArgb(37, 99, 235));
            _btnMoveTelaoNow.Click += delegate {
                if (_server != null && _server.Logger != null) _server.Logger.Info("SCREEN", "Botão Posicionar Agora acionado", "tela=" + _server.TelaoScreenNumber);
                ApplyFixedScreenPlacement(true);
            };

            _lblTelaoScreenStatus = new Label();
            _lblTelaoScreenStatus.Location = new Point(542, 11);
            _lblTelaoScreenStatus.Size = new Size(180, 20);
            _lblTelaoScreenStatus.ForeColor = Color.FromArgb(148, 163, 184);
            _lblTelaoScreenStatus.Font = new Font("Segoe UI", 8.2f);
            _lblTelaoScreenStatus.TextAlign = ContentAlignment.MiddleRight;

            telaoScreenPanel.Controls.AddRange(new Control[] { lblTelaoCap, _cmbTelaoScreen, _btnMoveTelaoNow, _lblTelaoScreenStatus });
            this.Controls.Add(telaoScreenPanel);

            // Painel inferior exclusivo de Atualização Seletiva e Incremental (GitHub ou .db Local)
            Panel updatePanel = new Panel();
            updatePanel.Location = new Point(18, 468);
            updatePanel.Size = new Size(732, 110);
            updatePanel.BackColor = Color.FromArgb(24, 38, 72);

            _lblUpdateStatus = new Label();
            _lblUpdateStatus.Text = "Updater Incremental — selecione abaixo quais bancos atualizar (edições/louvores do usuário preservados)";
            _lblUpdateStatus.Location = new Point(12, 6);
            _lblUpdateStatus.Size = new Size(708, 22);
            _lblUpdateStatus.ForeColor = Color.FromArgb(203, 213, 225);
            _lblUpdateStatus.Font = new Font("Segoe UI", 8.4f);
            _lblUpdateStatus.TextAlign = ContentAlignment.MiddleLeft;

            _chkUpdApp = MakeCheckBox("Sistema/UI", 12, 33, true);
            _chkUpdCol = MakeCheckBox("Coletânea Principal", 112, 33, true);
            _chkUpdCiasAnim = MakeCheckBox("CIAs Animada", 268, 33, false);
            _chkUpdCiasSem = MakeCheckBox("CIAs Sem Animação", 392, 33, false);
            _chkUpdUser = MakeCheckBox("Avulsos (user_*.db)", 546, 33, false);

            _btnCheckUpdate = MakeButton("Checar GitHub", 12, 66, 134, 32, Color.FromArgb(14, 116, 144));
            _btnCheckUpdate.Click += delegate { RunCheckUpdateAsync(); };

            _btnApplyUpdate = MakeButton("Atualizar Selecionados", 154, 66, 180, 32, Color.FromArgb(21, 128, 61));
            _btnApplyUpdate.Click += delegate { RunApplyUpdateAsync(); };

            _btnLocalDbMerge = MakeButton("Mesclar .db Local...", 342, 66, 166, 32, Color.FromArgb(180, 83, 9));
            _btnLocalDbMerge.Click += delegate { RunLocalDbMergeDialog(); };

            updatePanel.Controls.AddRange(new Control[] {
                _lblUpdateStatus,
                _chkUpdApp, _chkUpdCol, _chkUpdCiasAnim, _chkUpdCiasSem, _chkUpdUser,
                _btnCheckUpdate, _btnApplyUpdate, _btnLocalDbMerge
            });
            this.Controls.Add(updatePanel);

            // Ícone na bandeja do sistema (System Tray) vinculado a Container + TaskbarCreated
            Icon safeTrayIcon = trayIconImg ?? appIcon ?? SystemIcons.Application;
            _trayIcon = new NotifyIcon(_components);
            _trayIcon.Icon = safeTrayIcon;
            _trayIcon.Text = string.Format("Projeção ICM v3.0 (Porta {0})", _server.Port);

            ContextMenuStrip menu = new ContextMenuStrip(_components);
            menu.Items.Add("Abrir Painel de Controle", null, delegate { LaunchBrowser(string.Format("http://localhost:{0}/index.html?desktop=1", _server.Port), true); });
            menu.Items.Add("Abrir Telão", null, delegate { OpenOrFocusTelao(); });
            menu.Items.Add("Checar Atualização (GitHub)", null, delegate { RestoreWindow(); RunCheckUpdateAsync(); });
            menu.Items.Add("Mostrar Janela do Servidor", null, delegate { RestoreWindow(); });
            menu.Items.Add("Ocultar na Bandeja", null, delegate { HideToTray(); });
            menu.Items.Add(new ToolStripSeparator());
            menu.Items.Add("Encerrar Projeção ICM", null, delegate { ShutdownEntireSystem(); });
            _trayIcon.ContextMenuStrip = menu;
            _trayIcon.DoubleClick += delegate { RestoreWindow(); };
            _trayIcon.MouseClick += delegate(object sender, MouseEventArgs me) {
                if (me.Button == MouseButtons.Left) RestoreWindow();
            };

            _server.OnStatusChanged = delegate {
                if (!this.IsDisposed && this.IsHandleCreated)
                {
                    try { this.BeginInvoke((MethodInvoker)RefreshStatusUi); } catch { }
                }
            };
            _server.OnOpenTelaoRequested = delegate {
                if (!this.IsDisposed && this.IsHandleCreated)
                {
                    try { this.BeginInvoke((MethodInvoker)OpenOrFocusTelao); } catch { }
                }
            };
            _server.OnScreenSettingChanged = delegate(int newScreen) {
                if (!this.IsDisposed && this.IsHandleCreated)
                {
                    try { this.BeginInvoke((MethodInvoker)delegate { RefreshScreensCombo(true); ApplyFixedScreenPlacement(true); }); } catch { }
                }
            };

            _displayChangedHandler = delegate {
                if (!this.IsDisposed && this.IsHandleCreated)
                {
                    try { this.BeginInvoke((MethodInvoker)delegate { RefreshScreensCombo(false); ApplyFixedScreenPlacement(false); }); } catch { }
                }
            };
            try { SystemEvents.DisplaySettingsChanged += _displayChangedHandler; } catch { }

            _desktopWatchdogTimer = new System.Windows.Forms.Timer(_components);
            _desktopWatchdogTimer.Interval = 1000;
            _desktopWatchdogTimer.Tick += delegate { RunDesktopWatchdogTick(); };
            _desktopWatchdogTimer.Start();

            this.Shown += delegate {
                try
                {
                    // Promove previamente no Windows 11 caso já exista registro sem preferência IsPromoted
                    bool newlyPromoted = false;
                    bool foundEntry = TryPromoteTrayIconOnWin11(out newlyPromoted);
                    _trayIcon.Visible = true;
                    if (!foundEntry) StartTrayPromotionCheck();
                }
                catch { }
            };

            this.FormClosing += delegate {
                CleanupBeforeExit();
            };

            RefreshScreensCombo(true);
            RefreshStatusUi();
        }

        private void RefreshScreensCombo(bool forceUpdate)
        {
            if (_cmbTelaoScreen == null || _cmbTelaoScreen.IsDisposed || _isShuttingDown) return;
            if (_cmbTelaoScreen.DroppedDown) return; // Nunca modifica o ComboBox enquanto a lista suspensa está aberta
            try
            {
                Screen[] screens = DesktopWindowManager.GetOrderedScreens();
                int curSaved = _server.TelaoScreenNumber;
                if (!forceUpdate && _lastKnownScreenCount == screens.Length && _cmbTelaoScreen.Items.Count > 0)
                {
                    if (!_cmbTelaoScreen.Focused && _cmbTelaoScreen.SelectedIndex != curSaved && curSaved < _cmbTelaoScreen.Items.Count)
                    {
                        _updatingScreensCombo = true;
                        _cmbTelaoScreen.SelectedIndex = curSaved;
                        _updatingScreensCombo = false;
                    }
                    return;
                }
                _lastKnownScreenCount = screens.Length;
                int maxChoices = Math.Max(Math.Max(4, screens.Length), curSaved);

                _updatingScreensCombo = true;
                _cmbTelaoScreen.Items.Clear();
                _cmbTelaoScreen.Items.Add("Automático (Livre)");
                for (int n = 1; n <= maxChoices; n++)
                {
                    if (n <= screens.Length)
                    {
                        Screen sc = screens[n - 1];
                        string pri = sc.Primary ? " Principal" : "";
                        _cmbTelaoScreen.Items.Add(string.Format("Tela {0}{1} ({2}x{3})", n, pri, sc.Bounds.Width, sc.Bounds.Height));
                    }
                    else
                    {
                        _cmbTelaoScreen.Items.Add(string.Format("Tela {0} (Desconectada)", n));
                    }
                }
                _cmbTelaoScreen.SelectedIndex = (curSaved >= 0 && curSaved < _cmbTelaoScreen.Items.Count) ? curSaved : 0;
            }
            catch (Exception ex)
            {
                if (_server != null && _server.Logger != null) _server.Logger.Error("SCREEN", "Erro ao atualizar lista de monitores", ex.Message);
            }
            finally
            {
                _updatingScreensCombo = false;
            }
        }

        private void UpdateScreenStatusLabel(Screen[] screens, int fixedNum)
        {
            if (_lblTelaoScreenStatus == null) return;
            if (fixedNum <= 0)
            {
                _lblTelaoScreenStatus.ForeColor = Color.FromArgb(148, 163, 184);
                _lblTelaoScreenStatus.Text = string.Format("{0} monitor(es) detectado(s)", screens.Length);
                return;
            }
            if (screens.Length >= fixedNum)
            {
                Screen tgt = screens[fixedNum - 1];
                _lblTelaoScreenStatus.ForeColor = Color.FromArgb(52, 211, 153);
                _lblTelaoScreenStatus.Text = string.Format("Fixo: Tela {0} ({1}x{2})", fixedNum, tgt.Bounds.Width, tgt.Bounds.Height);
            }
            else
            {
                _lblTelaoScreenStatus.ForeColor = Color.FromArgb(251, 191, 36);
                _lblTelaoScreenStatus.Text = string.Format("Aguardando Tela {0} surgir...", fixedNum);
            }
        }

        public void OpenOrFocusTelao()
        {
            IntPtr existing = DesktopWindowManager.FindTelaoWindow();
            int fixedNum = _server.TelaoScreenNumber;
            Screen[] screens = DesktopWindowManager.GetOrderedScreens();
            Screen target = (fixedNum > 0 && screens.Length >= fixedNum) ? screens[fixedNum - 1] : null;

            if (existing != IntPtr.Zero && DesktopWindowManager.IsWindow(existing))
            {
                if (target != null)
                {
                    DesktopWindowManager.MoveTelaoToScreenAndFullscreen(existing, target);
                }
                else
                {
                    DesktopWindowManager.FocusWindow(existing);
                }
                UpdateScreenStatusLabel(screens, fixedNum);
                return;
            }

            string telaoUrl = string.Format("http://localhost:{0}/view.html", _server.Port);
            if (_server != null && _server.Logger != null)
            {
                _server.Logger.Info("TELAO", "Abrindo janela do Telão via WebView", string.Format("monitorFixo={0}, detectado={1}", fixedNum, target != null ? target.DeviceName : "auto"));
            }
            LaunchBrowser(telaoUrl, true, target, target != null);
            UpdateScreenStatusLabel(screens, fixedNum);
        }

        private void ApplyFixedScreenPlacement(bool forceFocusIfFound)
        {
            try
            {
                int fixedNum = _server.TelaoScreenNumber;
                Screen[] screens = DesktopWindowManager.GetOrderedScreens();
                UpdateScreenStatusLabel(screens, fixedNum);
                if (fixedNum <= 0 || screens.Length < fixedNum) return;

                Screen target = screens[fixedNum - 1];
                IntPtr telaoHwnd = DesktopWindowManager.FindTelaoWindow();
                if (telaoHwnd != IntPtr.Zero)
                {
                    bool moved = DesktopWindowManager.MoveTelaoToScreenAndFullscreen(telaoHwnd, target);
                    if (moved && _server != null && _server.Logger != null)
                    {
                        _server.Logger.Info("SCREEN", "Telão reposicionado em tela cheia automaticamente", string.Format("tela={0}, resolucao={1}x{2}", fixedNum, target.Bounds.Width, target.Bounds.Height));
                    }
                    if (moved || forceFocusIfFound)
                    {
                        _lblTelaoScreenStatus.ForeColor = Color.FromArgb(52, 211, 153);
                        _lblTelaoScreenStatus.Text = string.Format("Tela {0} em tela cheia", fixedNum);
                    }
                }
            }
            catch (Exception ex)
            {
                if (_server != null && _server.Logger != null) _server.Logger.Error("SCREEN", "Erro ao posicionar Telão na tela fixa", ex.Message);
            }
        }

        private void RunDesktopWatchdogTick()
        {
            if (_isShuttingDown || this.IsDisposed) return;

            try
            {
                // 1. Verifica surgimento/alteração de monitores do Windows e encaixa o Telão na tela fixa
                RefreshScreensCombo(false);
                ApplyFixedScreenPlacement(false);

                // Não encerra enquanto o usuário interage com a lista suspensa da janela desktop
                if (_cmbTelaoScreen != null && _cmbTelaoScreen.DroppedDown) return;

                if (_server != null && _server.HostConnected)
                {
                    _hostSseEverConnected = true;
                }

                // 2. Verifica se o WebView do Painel abriu e realmente foi fechado pelo usuário
                IntPtr currentPainel = DesktopWindowManager.FindPainelWindow();
                if (currentPainel != IntPtr.Zero && DesktopWindowManager.IsWindow(currentPainel))
                {
                    _painelHwnd = currentPainel;
                    _painelEverSeen = true;
                    _painelMissingTicks = 0;
                    return;
                }

                // Só considera fechado se já vimos a janela E o cliente SSE de index.html desconectou completamente
                if (_painelEverSeen && _hostSseEverConnected && _server != null && !_server.HostConnected)
                {
                    if (_painelHwnd == IntPtr.Zero || !DesktopWindowManager.IsWindow(_painelHwnd))
                    {
                        _painelMissingTicks++;
                        if (_painelMissingTicks >= 3)
                        {
                            if (_server.Logger != null)
                            {
                                _server.Logger.Info("LIFECYCLE", "Painel WebView fechado pelo usuário — encerrando todo o sistema.", "");
                            }
                            ShutdownEntireSystem();
                        }
                    }
                    else
                    {
                        _painelMissingTicks = 0;
                    }
                }
                else
                {
                    _painelMissingTicks = 0;
                }
            }
            catch (Exception ex)
            {
                if (_server != null && _server.Logger != null) _server.Logger.Error("WATCHDOG", "Erro no watchdog desktop", ex.Message);
            }
        }

        private void CleanupBeforeExit()
        {
            if (_isShuttingDown) return;
            _isShuttingDown = true;

            if (_displayChangedHandler != null)
            {
                try { SystemEvents.DisplaySettingsChanged -= _displayChangedHandler; } catch { }
                _displayChangedHandler = null;
            }
            if (_desktopWatchdogTimer != null)
            {
                try { _desktopWatchdogTimer.Stop(); _desktopWatchdogTimer.Dispose(); } catch { }
                _desktopWatchdogTimer = null;
            }
            if (_trayPromoteTimer != null)
            {
                try { _trayPromoteTimer.Stop(); _trayPromoteTimer.Dispose(); } catch { }
                _trayPromoteTimer = null;
            }

            DesktopWindowManager.CloseAllAppWebViews();

            try
            {
                if (_trayIcon != null)
                {
                    _trayIcon.Visible = false;
                    _trayIcon.Dispose();
                }
            }
            catch { }
            if (_picQr != null && _picQr.Image != null)
            {
                _picQr.Image.Dispose();
                _picQr.Image = null;
            }
            if (_picLogo != null && _picLogo.Image != null)
            {
                _picLogo.Image.Dispose();
                _picLogo.Image = null;
            }
            try { _components.Dispose(); } catch { }
            try { _server.Stop(); } catch { }
        }

        public void ShutdownEntireSystem()
        {
            CleanupBeforeExit();
            try { Application.Exit(); } catch { }
        }

        private void StartTrayPromotionCheck()
        {
            if (_trayPromoteTimer != null) return;
            _trayPromoteAttempts = 0;
            _trayPromoteTimer = new System.Windows.Forms.Timer(_components);
            _trayPromoteTimer.Interval = 500;
            _trayPromoteTimer.Tick += delegate {
                _trayPromoteAttempts++;
                bool newlyPromoted = false;
                bool resolved = TryPromoteTrayIconOnWin11(out newlyPromoted);
                if (newlyPromoted && _trayIcon != null)
                {
                    try
                    {
                        _trayIcon.Visible = false;
                        _trayIcon.Visible = true;
                    }
                    catch { }
                }
                if ((resolved || _trayPromoteAttempts >= 8) && _trayPromoteTimer != null)
                {
                    _trayPromoteTimer.Stop();
                    _trayPromoteTimer.Dispose();
                    _trayPromoteTimer = null;
                }
            };
            _trayPromoteTimer.Start();
        }

        public static bool IsOwnNotifyIconEntry(string entryExePath, string entryTooltip, string selfExePath)
        {
            if (string.IsNullOrEmpty(entryExePath) || string.IsNullOrEmpty(selfExePath)) return false;
            string cleanEntry = entryExePath.Trim();
            string cleanSelf = Path.GetFullPath(selfExePath);

            try
            {
                if (Path.IsPathRooted(cleanEntry) && !cleanEntry.StartsWith("{", StringComparison.Ordinal))
                {
                    if (string.Equals(Path.GetFullPath(cleanEntry), cleanSelf, StringComparison.OrdinalIgnoreCase))
                        return true;
                }
            }
            catch { }

            string exeFileName = Path.GetFileName(cleanSelf);
            if (!string.IsNullOrEmpty(exeFileName) &&
                cleanEntry.EndsWith("\\" + exeFileName, StringComparison.OrdinalIgnoreCase) &&
                !string.IsNullOrEmpty(entryTooltip) &&
                entryTooltip.StartsWith("Projeção ICM", StringComparison.OrdinalIgnoreCase))
            {
                return true;
            }
            return false;
        }

        public static bool TryPromoteTrayIconOnWin11(out bool newlyPromoted)
        {
            newlyPromoted = false;
            bool foundAny = false;
            try
            {
                string selfExe = Application.ExecutablePath;
                using (RegistryKey root = Registry.CurrentUser.OpenSubKey(@"Control Panel\NotifyIconSettings", false))
                {
                    if (root == null) return true; // Windows 10 ou anterior
                    string[] names = root.GetSubKeyNames();
                    for (int i = 0; i < names.Length; i++)
                    {
                        using (RegistryKey subRead = root.OpenSubKey(names[i], false))
                        {
                            if (subRead == null) continue;
                            string exePath = subRead.GetValue("ExecutablePath") as string;
                            string tip = subRead.GetValue("InitialTooltip") as string;
                            if (!IsOwnNotifyIconEntry(exePath, tip, selfExe)) continue;

                            foundAny = true;
                            if (subRead.GetValue("IsPromoted") == null)
                            {
                                using (RegistryKey subWrite = root.OpenSubKey(names[i], true))
                                {
                                    if (subWrite != null && subWrite.GetValue("IsPromoted") == null)
                                    {
                                        subWrite.SetValue("IsPromoted", 1, RegistryValueKind.DWord);
                                        newlyPromoted = true;
                                    }
                                }
                            }
                        }
                    }
                }
            }
            catch { }
            return foundAny;
        }

        protected override void WndProc(ref Message m)
        {
            if (WM_TASKBARCREATED != 0 && m.Msg == (int)WM_TASKBARCREATED && _trayIcon != null)
            {
                try
                {
                    _trayIcon.Visible = false;
                    _trayIcon.Visible = true;
                }
                catch { }
            }
            base.WndProc(ref m);
        }

        private void HideToTray()
        {
            bool newlyPromoted = false;
            TryPromoteTrayIconOnWin11(out newlyPromoted);
            if (!_trayIcon.Visible || newlyPromoted)
            {
                try
                {
                    if (newlyPromoted) _trayIcon.Visible = false;
                    _trayIcon.Visible = true;
                }
                catch { }
            }
            this.Hide();
            try
            {
                _trayIcon.ShowBalloonTip(3000, "Projeção ICM v3.0", "Servidor ativo na bandeja do sistema (próximo ao relógio ou em ^).", ToolTipIcon.Info);
            }
            catch { }
        }

        public void RestoreWindow()
        {
            this.Show();
            this.ShowInTaskbar = true;
            this.WindowState = FormWindowState.Normal;
            this.BringToFront();
            this.Activate();
        }

        public void RefreshStatusUi()
        {
            List<string> ips = ProjectionHttpServer.ObterIpsLocais();
            if (ips.Count == 0) ips.Add("127.0.0.1");

            string prevIp = (_cmbIps.SelectedItem != null) ? _cmbIps.SelectedItem.ToString() : "";
            bool listChanged = _cmbIps.Items.Count != ips.Count;
            if (!listChanged)
            {
                for (int i = 0; i < ips.Count; i++)
                {
                    if (!string.Equals(_cmbIps.Items[i].ToString(), ips[i], StringComparison.Ordinal))
                    {
                        listChanged = true;
                        break;
                    }
                }
            }
            if (listChanged)
            {
                _updatingIps = true;
                _cmbIps.Items.Clear();
                foreach (string ip in ips) _cmbIps.Items.Add(ip);
                int selIdx = !string.IsNullOrEmpty(prevIp) ? ips.IndexOf(prevIp) : 0;
                _cmbIps.SelectedIndex = selIdx >= 0 ? selIdx : 0;
                _updatingIps = false;
            }

            string ipHost = (_cmbIps.SelectedItem != null) ? _cmbIps.SelectedItem.ToString() : ips[0];
            bool pinOn = _server.PinEnabled;
            string pin = _server.Pin;
            _currentWifiUrl = pinOn
                ? string.Format("http://{0}:{1}/controle.html?pin={2}", ipHost, _server.Port, pin)
                : string.Format("http://{0}:{1}/controle.html", ipHost, _server.Port);
            _txtWifiUrl.Text = _currentWifiUrl;

            if (!string.Equals(_lastQrUrl, _currentWifiUrl, StringComparison.Ordinal))
            {
                _lastQrUrl = _currentWifiUrl;
                Image oldImg = _picQr.Image;
                _picQr.Image = OfflineQrGenerator.RenderBitmap(_currentWifiUrl, 186);
                if (oldImg != null) oldImg.Dispose();
            }

            _lblPin.Text = pinOn ? ("PIN Wi-Fi: " + pin) : "PIN Wi-Fi: Desativado";
            _btnTogglePin.Text = pinOn ? "Desativar PIN" : "Ativar PIN";
            _lblStatus.Text = string.Format("● Servidor local ativo na porta {0}", _server.Port);
            _txtPanelUrl.Text = string.Format("http://localhost:{0}/index.html", _server.Port);
            _txtObsUrl.Text = string.Format("http://localhost:{0}/obs.html", _server.Port);
            if (_trayIcon != null) _trayIcon.Text = string.Format("Projeção ICM v3.0 (Porta {0})", _server.Port);
            if (_numPort != null && _numPort.Value != _server.Port && _server.Port >= 1024 && _server.Port <= 65535)
                _numPort.Value = _server.Port;
            int count = _server.RemotesCount;
            string mobileTxt = count == 0 ? "Nenhum celular conectado" : (count == 1 ? "1 celular conectado" : count + " celulares conectados");
            string hostTxt = _server.HostConnected ? "Painel conectado" : "Aguardando painel";
            _lblWifiCount.Text = string.Format("{0} • {1}", mobileTxt, hostTxt);
        }

        private void ApplyPortChange()
        {
            int targetPort = (int)_numPort.Value;
            string errMsg;
            if (_server.RestartPort(targetPort, out errMsg))
            {
                try
                {
                    string portFile = Path.Combine(
                        Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),
                        "ProjecaoICM",
                        ".active_port");
                    Directory.CreateDirectory(Path.GetDirectoryName(portFile));
                    File.WriteAllText(portFile, _server.Port.ToString());
                }
                catch { }
                RefreshStatusUi();
                MessageBox.Show(
                    string.Format("Porta do servidor alterada e salva com sucesso para {0}.\nO endereço agora é http://localhost:{0}/index.html", _server.Port),
                    "Porta Alterada",
                    MessageBoxButtons.OK,
                    MessageBoxIcon.Information);
            }
            else
            {
                MessageBox.Show(errMsg ?? "Não foi possível alterar a porta.", "Projeção ICM", MessageBoxButtons.OK, MessageBoxIcon.Warning);
                if (_server.Port >= 1024 && _server.Port <= 65535) _numPort.Value = _server.Port;
            }
        }

        private void SetUpdaterButtonsEnabled(bool enabled)
        {
            _btnCheckUpdate.Enabled = enabled;
            _btnApplyUpdate.Enabled = enabled;
            if (_btnLocalDbMerge != null) _btnLocalDbMerge.Enabled = enabled;
        }

        private void RunCheckUpdateAsync()
        {
            SetUpdaterButtonsEnabled(false);
            _lblUpdateStatus.ForeColor = Color.FromArgb(251, 191, 36);
            _lblUpdateStatus.Text = "Verificando atualizações no GitHub...";

            ThreadPool.QueueUserWorkItem(delegate {
                UpdateCheckResult chk = SystemUpdater.CheckForUpdates(_webRoot);
                if (this.IsDisposed || !this.IsHandleCreated) return;
                try
                {
                    this.BeginInvoke((MethodInvoker)delegate {
                        SetUpdaterButtonsEnabled(true);
                        if (!chk.Ok)
                        {
                            _lblUpdateStatus.ForeColor = Color.FromArgb(248, 113, 113);
                            _lblUpdateStatus.Text = "Erro ao checar GitHub: " + chk.Error;
                        }
                        else if (chk.UpdateAvailable)
                        {
                            _lblUpdateStatus.ForeColor = Color.FromArgb(52, 211, 153);
                            string shortSha = !string.IsNullOrEmpty(chk.RemoteSha) && chk.RemoteSha.Length >= 7 ? chk.RemoteSha.Substring(0, 7) : chk.RemoteSha;
                            _lblUpdateStatus.Text = string.Format("Nova versão disponível ({0}): {1}", shortSha, chk.CommitMessage);
                        }
                        else
                        {
                            _lblUpdateStatus.ForeColor = Color.FromArgb(148, 163, 184);
                            _lblUpdateStatus.Text = "Sistema já está atualizado na última versão do repositório.";
                        }
                    });
                }
                catch { }
            });
        }

        private void RunApplyUpdateAsync()
        {
            UpdateSelectionOptions opts = new UpdateSelectionOptions
            {
                UpdateAppFiles = _chkUpdApp == null || _chkUpdApp.Checked,
                UpdateColetanea = _chkUpdCol == null || _chkUpdCol.Checked,
                UpdateCiasAnimada = _chkUpdCiasAnim != null && _chkUpdCiasAnim.Checked,
                UpdateCiasSemAnimacao = _chkUpdCiasSem != null && _chkUpdCiasSem.Checked,
                UpdateUserDb = _chkUpdUser != null && _chkUpdUser.Checked,
                RemoveDeletedOfficial = true
            };
            if (!opts.UpdateAppFiles && !opts.UpdateColetanea && !opts.UpdateCiasAnimada && !opts.UpdateCiasSemAnimacao && !opts.UpdateUserDb)
            {
                MessageBox.Show("Marque pelo menos um item (Sistema ou banco de louvores) para atualizar.", "Updater Incremental", MessageBoxButtons.OK, MessageBoxIcon.Information);
                return;
            }

            List<string> alvoNomes = new List<string>();
            if (opts.UpdateAppFiles) alvoNomes.Add("Sistema/UI");
            if (opts.UpdateColetanea) alvoNomes.Add("Coletânea Principal");
            if (opts.UpdateCiasAnimada) alvoNomes.Add("CIAs Animada");
            if (opts.UpdateCiasSemAnimacao) alvoNomes.Add("CIAs Sem Animação");
            if (opts.UpdateUserDb) alvoNomes.Add("Avulsos (user_*.db)");

            DialogResult confirm = MessageBox.Show(
                string.Format("Aplicar update incremental em: {0}?\n\nSomente itens novos, alterados ou removidos na origem serão processados; todos os louvores criados ou editados por você serão preservados.", string.Join(", ", alvoNomes.ToArray())),
                "Atualizar Selecionados",
                MessageBoxButtons.YesNo,
                MessageBoxIcon.Question);
            if (confirm != DialogResult.Yes) return;

            SetUpdaterButtonsEnabled(false);
            _lblUpdateStatus.ForeColor = Color.FromArgb(251, 191, 36);
            _lblUpdateStatus.Text = "Baixando e mesclando itens selecionados incrementalmente...";

            ThreadPool.QueueUserWorkItem(delegate {
                UpdateApplyResult appRes = SystemUpdater.DownloadAndApply(_webRoot, opts, _server.Logger);
                if (this.IsDisposed || !this.IsHandleCreated) return;
                try
                {
                    this.BeginInvoke((MethodInvoker)delegate {
                        if (appRes.Ok)
                        {
                            _lblUpdateStatus.ForeColor = Color.FromArgb(52, 211, 153);
                            string dbTxt = appRes.MergeSummary != null && appRes.MergeSummary.DbFilesTouched > 0
                                ? string.Format(" | DB: +{0} ~{1} -{2} (preservados: {3})", appRes.MergeSummary.Added, appRes.MergeSummary.Updated, appRes.MergeSummary.Removed, appRes.MergeSummary.Preserved)
                                : "";
                            _lblUpdateStatus.Text = string.Format("Atualizado ({0} arquivo(s){1}).", appRes.UpdatedFiles, dbTxt);
                            if (opts.UpdateAppFiles || appRes.RequiresExeSwap)
                            {
                                SystemUpdater.ScheduleRestart(Application.ExecutablePath, _server.Logger);
                                Application.Exit();
                            }
                            else
                            {
                                SetUpdaterButtonsEnabled(true);
                                MessageBox.Show("Bancos atualizados incrementalmente com sucesso!\n" + _lblUpdateStatus.Text + "\n\nRecarregue a página do painel para ver as alterações.", "Updater Incremental", MessageBoxButtons.OK, MessageBoxIcon.Information);
                            }
                        }
                        else
                        {
                            SetUpdaterButtonsEnabled(true);
                            _lblUpdateStatus.ForeColor = Color.FromArgb(248, 113, 113);
                            _lblUpdateStatus.Text = "Erro na atualização: " + appRes.Error;
                        }
                    });
                }
                catch { }
            });
        }

        private void RunLocalDbMergeDialog()
        {
            using (OpenFileDialog ofd = new OpenFileDialog())
            {
                ofd.Title = "Selecionar Banco SQLite (.db) para Update Incremental";
                ofd.Filter = "Banco SQLite (*.db)|*.db|Todos os arquivos (*.*)|*.*";
                ofd.InitialDirectory = SqliteHymnRepository.ResolveDataDir(_webRoot);
                if (ofd.ShowDialog(this) != DialogResult.OK) return;

                string selPath = ofd.FileName;
                DialogResult remAsk = MessageBox.Show(
                    "Deseja remover louvores oficiais que tenham sido excluídos nesse arquivo de atualização?\n\n" +
                    "• SIM: Sincronização completa (adiciona novos, atualiza alterados, remove oficiais ausentes; louvores editados/criados por você continuam intactos).\n" +
                    "• NÃO: Apenas adiciona novos e atualiza oficiais alterados.\n" +
                    "• CANCELAR: Aborta a operação.",
                    "Mesclar Banco Incrementalmente",
                    MessageBoxButtons.YesNoCancel,
                    MessageBoxIcon.Question);
                if (remAsk == DialogResult.Cancel) return;
                bool removeDeleted = (remAsk == DialogResult.Yes);

                SetUpdaterButtonsEnabled(false);
                _lblUpdateStatus.ForeColor = Color.FromArgb(251, 191, 36);
                _lblUpdateStatus.Text = "Mesclando banco local incrementalmente: " + Path.GetFileName(selPath) + "...";

                ThreadPool.QueueUserWorkItem(delegate {
                    Dictionary<string, object> res;
                    try
                    {
                        byte[] bytes = File.ReadAllBytes(selPath);
                        res = _server.HymnDb.MergeLocalDatabaseBytes("auto", bytes, Path.GetFileName(selPath), removeDeleted, _server.Logger);
                    }
                    catch (Exception ex)
                    {
                        res = new Dictionary<string, object> { { "ok", false }, { "error", ex.Message } };
                    }
                    if (this.IsDisposed || !this.IsHandleCreated) return;
                    try
                    {
                        this.BeginInvoke((MethodInvoker)delegate {
                            SetUpdaterButtonsEnabled(true);
                            if (res.ContainsKey("ok") && (bool)res["ok"])
                            {
                                _lblUpdateStatus.ForeColor = Color.FromArgb(52, 211, 153);
                                string msg = string.Format("Mesclado em {0}: +{1} adicionados, ~{2} atualizados, -{3} removidos, {4} preservados ({5} sem alteração).",
                                    res["targetFile"], res["added"], res["updated"], res["removed"], res["preserved"], res["unchanged"]);
                                _lblUpdateStatus.Text = msg;
                                MessageBox.Show(msg, "Update Incremental Concluído", MessageBoxButtons.OK, MessageBoxIcon.Information);
                            }
                            else
                            {
                                _lblUpdateStatus.ForeColor = Color.FromArgb(248, 113, 113);
                                _lblUpdateStatus.Text = "Falha no merge local: " + (res.ContainsKey("error") ? Convert.ToString(res["error"]) : "Erro desconhecido");
                            }
                        });
                    }
                    catch { }
                });
            }
        }

        private static CheckBox MakeCheckBox(string text, int x, int y, bool checkedByDefault)
        {
            CheckBox cb = new CheckBox();
            cb.Text = text;
            cb.Location = new Point(x, y);
            cb.AutoSize = true;
            cb.Checked = checkedByDefault;
            cb.ForeColor = Color.FromArgb(226, 232, 240);
            cb.Font = new Font("Segoe UI", 8.2f);
            cb.Cursor = Cursors.Hand;
            return cb;
        }

        private static Label MakeSectionLabel(string text, int x, int y)
        {
            Label l = new Label();
            l.Text = text;
            l.Location = new Point(x, y);
            l.AutoSize = true;
            l.ForeColor = Color.FromArgb(203, 213, 225);
            l.Font = new Font("Segoe UI", 9f, FontStyle.Bold);
            return l;
        }

        private static TextBox MakeUrlBox(string text, int x, int y, int w)
        {
            TextBox tb = new TextBox();
            tb.Text = text;
            tb.Location = new Point(x, y);
            tb.Width = w;
            tb.ReadOnly = true;
            tb.BackColor = Color.FromArgb(30, 41, 59);
            tb.ForeColor = Color.White;
            tb.BorderStyle = BorderStyle.FixedSingle;
            return tb;
        }

        private static Button MakeButton(string text, int x, int y, int w, int h, Color bg)
        {
            Button b = new Button();
            b.Text = text;
            b.Location = new Point(x, y);
            b.Size = new Size(w, h);
            b.FlatStyle = FlatStyle.Flat;
            b.FlatAppearance.BorderSize = 0;
            b.BackColor = bg;
            b.ForeColor = Color.White;
            b.Font = new Font("Segoe UI", 8.8f, FontStyle.Bold);
            b.Cursor = Cursors.Hand;
            return b;
        }

        private static string FindAppBrowserExecutable()
        {
            string[] regExeNames = new string[] { "msedge.exe", "chrome.exe" };
            for (int i = 0; i < regExeNames.Length; i++)
            {
                string sub = @"SOFTWARE\Microsoft\Windows\CurrentVersion\App Paths\" + regExeNames[i];
                try
                {
                    using (RegistryKey k1 = Registry.LocalMachine.OpenSubKey(sub))
                    {
                        string v = k1 != null ? (k1.GetValue(null) as string) : null;
                        if (!string.IsNullOrEmpty(v) && File.Exists(v)) return v;
                    }
                }
                catch { }
                try
                {
                    using (RegistryKey k2 = Registry.CurrentUser.OpenSubKey(sub))
                    {
                        string v = k2 != null ? (k2.GetValue(null) as string) : null;
                        if (!string.IsNullOrEmpty(v) && File.Exists(v)) return v;
                    }
                }
                catch { }
            }
            string pf86 = Environment.GetFolderPath(Environment.SpecialFolder.ProgramFilesX86);
            string pf = Environment.GetFolderPath(Environment.SpecialFolder.ProgramFiles);
            string lad = Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData);
            string[] candidates = new string[] {
                Path.Combine(pf86, @"Microsoft\Edge\Application\msedge.exe"),
                Path.Combine(pf, @"Microsoft\Edge\Application\msedge.exe"),
                Path.Combine(pf, @"Google\Chrome\Application\chrome.exe"),
                Path.Combine(pf86, @"Google\Chrome\Application\chrome.exe"),
                Path.Combine(lad, @"Google\Chrome\Application\chrome.exe")
            };
            for (int c = 0; c < candidates.Length; c++)
            {
                if (!string.IsNullOrEmpty(candidates[c]) && File.Exists(candidates[c])) return candidates[c];
            }
            return null;
        }

        public static void LaunchBrowser(string url)
        {
            LaunchBrowser(url, true, null, false);
        }

        public static void LaunchBrowser(string url, bool asAppWindow)
        {
            LaunchBrowser(url, asAppWindow, null, false);
        }

        public static void LaunchBrowser(string url, bool asAppWindow, Screen targetScreen, bool startFullscreen)
        {
            if (asAppWindow)
            {
                try
                {
                    string browserExe = FindAppBrowserExecutable();
                    if (!string.IsNullOrEmpty(browserExe))
                    {
                        string webProfile = DesktopWindowManager.GetWebProfileDir();
                        try { Directory.CreateDirectory(webProfile); } catch { }
                        StringBuilder sbArgs = new StringBuilder();
                        sbArgs.Append("--user-data-dir=\"").Append(webProfile).Append("\" ");
                        sbArgs.Append("--no-first-run --no-default-browser-check --autoplay-policy=no-user-gesture-required ");
                        if (targetScreen != null)
                        {
                            sbArgs.AppendFormat("--window-position={0},{1} --window-size={2},{3} ",
                                targetScreen.Bounds.X, targetScreen.Bounds.Y,
                                targetScreen.Bounds.Width, targetScreen.Bounds.Height);
                        }
                        if (startFullscreen)
                        {
                            sbArgs.Append("--start-fullscreen ");
                        }
                        sbArgs.Append("--app=\"").Append(url).Append("\" --new-window");

                        Process.Start(new ProcessStartInfo(browserExe, sbArgs.ToString())
                        {
                            UseShellExecute = false
                        });
                        return;
                    }
                }
                catch { }
            }
            try
            {
                Process.Start(new ProcessStartInfo(url) { UseShellExecute = true });
                return;
            }
            catch { }
            string[] browsers = new string[] { "msedge.exe", "chrome.exe" };
            for (int i = 0; i < browsers.Length; i++)
            {
                try
                {
                    Process.Start(new ProcessStartInfo(browsers[i], url) { UseShellExecute = true });
                    return;
                }
                catch { }
            }
        }
    }

    static class Program
    {
        private const string BundleVersion = "3.0";

        [STAThread]
        static int Main(string[] args)
        {
            for (int i = 0; i < args.Length; i++)
            {
                if (args[i] == "--self-test")
                {
                    return RunSelfTest();
                }
            }

            const string restoreEventName = "ProjecaoICM_v22_RestoreWindow_Event";
            bool createdNew;
            string portFile = Path.Combine(
                Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),
                "ProjecaoICM",
                ".active_port");
            using (Mutex singleInstance = new Mutex(true, "ProjecaoICM_v22_DesktopApp_Mutex", out createdNew))
            {
                if (!createdNew)
                {
                    try
                    {
                        using (EventWaitHandle ev = EventWaitHandle.OpenExisting(restoreEventName))
                            ev.Set();
                    }
                    catch { }

                    int activePort = 3000;
                    try
                    {
                        if (File.Exists(portFile))
                            int.TryParse(File.ReadAllText(portFile).Trim(), out activePort);
                    }
                    catch { }
                    if (activePort <= 0) activePort = 3000;
                    MainForm.LaunchBrowser(string.Format("http://localhost:{0}/index.html?desktop=1", activePort));
                    return 0;
                }

                Application.EnableVisualStyles();
                Application.SetCompatibleTextRenderingDefault(false);
                Application.SetUnhandledExceptionMode(UnhandledExceptionMode.CatchException);

                string webRoot = ResolveWebRoot();
                SystemFileLogger sysLogger = new SystemFileLogger(webRoot);
                sysLogger.RecycleIfExpired();

                Application.ThreadException += delegate(object sender, ThreadExceptionEventArgs te) {
                    sysLogger.Error("UI_EXCEPTION", "Exceção não tratada na interface Windows Forms", te.Exception != null ? te.Exception.ToString() : "");
                };
                AppDomain.CurrentDomain.UnhandledException += delegate(object sender, UnhandledExceptionEventArgs ue) {
                    sysLogger.Error("DOMAIN_EXCEPTION", "Exceção fatal no AppDomain", ue.ExceptionObject != null ? ue.ExceptionObject.ToString() : "");
                };

                ServerSettings settings = ServerSettingsManager.LoadSettings(webRoot, true);
                ProjectionHttpServer server = new ProjectionHttpServer(webRoot, null, settings.PinEnabled, sysLogger);
                try
                {
                    server.Start(settings.Port);
                    sysLogger.Info("SERVER", "Servidor desktop v3.0 iniciado", string.Format("porta={0}, pinEnabled={1}, webRoot={2}", server.Port, settings.PinEnabled, webRoot));
                    try
                    {
                        Directory.CreateDirectory(Path.GetDirectoryName(portFile));
                        File.WriteAllText(portFile, server.Port.ToString());
                    }
                    catch { }
                }
                catch (Exception ex)
                {
                    sysLogger.Error("SERVER", "Falha crítica ao iniciar servidor HTTP", ex.Message);
                    MessageBox.Show(
                        "Não foi possível iniciar o servidor local na porta " + settings.Port + ".\n\nDetalhe: " + ex.Message,
                        "Projeção ICM",
                        MessageBoxButtons.OK,
                        MessageBoxIcon.Error);
                    return 1;
                }

                Icon appIcon = LoadEmbeddedAppIcon(new Size(48, 48));
                Size traySize = (SystemInformation.SmallIconSize.Width >= 32) ? SystemInformation.SmallIconSize : new Size(32, 32);
                Icon trayIconImg = LoadEmbeddedAppIcon(traySize);

                MainForm form = new MainForm(server, webRoot, appIcon, trayIconImg);
                // Abre automaticamente o painel WebView (--app) e logo em seguida o Telão sem bloqueio de pop-ups
                bool startupLaunched = false;
                form.Shown += delegate {
                    if (startupLaunched) return;
                    startupLaunched = true;
                    MainForm.LaunchBrowser(string.Format("http://localhost:{0}/index.html?desktop=1", server.Port), true);
                    System.Windows.Forms.Timer tLaunchTelao = new System.Windows.Forms.Timer();
                    tLaunchTelao.Interval = 450;
                    tLaunchTelao.Tick += delegate {
                        tLaunchTelao.Stop();
                        tLaunchTelao.Dispose();
                        if (!form.IsDisposed) form.OpenOrFocusTelao();
                    };
                    tLaunchTelao.Start();
                };

                using (EventWaitHandle restoreEv = new EventWaitHandle(false, EventResetMode.AutoReset, restoreEventName))
                {
                    RegisteredWaitHandle waitReg = ThreadPool.RegisterWaitForSingleObject(
                        restoreEv,
                        delegate {
                            if (!form.IsDisposed && form.IsHandleCreated)
                            {
                                try { form.BeginInvoke((MethodInvoker)form.RestoreWindow); } catch { }
                            }
                        },
                        null,
                        -1,
                        false);
                    try
                    {
                        Application.Run(form);
                    }
                    finally
                    {
                        try { waitReg.Unregister(null); } catch { }
                    }
                }
                try { if (File.Exists(portFile)) File.Delete(portFile); } catch { }
                GC.KeepAlive(appIcon);
                GC.KeepAlive(trayIconImg);
                GC.KeepAlive(singleInstance);
                return 0;
            }
        }

        public static Icon LoadEmbeddedAppIcon(Size desiredSize)
        {
            try
            {
                using (Stream icoStream = Assembly.GetExecutingAssembly().GetManifestResourceStream("app_icon.ico"))
                {
                    if (icoStream != null)
                    {
                        return new Icon(icoStream, desiredSize);
                    }
                }
            }
            catch { }

            try
            {
                Icon assoc = Icon.ExtractAssociatedIcon(Application.ExecutablePath);
                if (assoc != null) return assoc;
            }
            catch { }

            return SystemIcons.Application;
        }

        public static string ResolveWebRoot()
        {
            string exeDir = AppDomain.CurrentDomain.BaseDirectory;
            if (File.Exists(Path.Combine(exeDir, "index.html")) &&
                File.Exists(Path.Combine(exeDir, "view.html")) &&
                File.Exists(Path.Combine(exeDir, "data", "coletanea.db")))
            {
                return exeDir;
            }

            string appDataRoot = Path.Combine(
                Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),
                "ProjecaoICM",
                "app");
            ExtractEmbeddedBundle(appDataRoot);
            return appDataRoot;
        }

        public static void ExtractEmbeddedBundle(string targetDir)
        {
            string stampFile = Path.Combine(targetDir, ".bundle_version");
            if (File.Exists(stampFile) &&
                File.ReadAllText(stampFile).Trim() == BundleVersion &&
                File.Exists(Path.Combine(targetDir, "index.html")))
            {
                return;
            }

            if (!Directory.Exists(targetDir)) Directory.CreateDirectory(targetDir);

            using (Stream resStream = Assembly.GetExecutingAssembly().GetManifestResourceStream("app_bundle.zip"))
            {
                if (resStream == null)
                    throw new InvalidOperationException("Recurso embutido app_bundle.zip não encontrado no executável.");

                using (ZipArchive zip = new ZipArchive(resStream, ZipArchiveMode.Read))
                {
                    string targetPrefix = Path.GetFullPath(targetDir).TrimEnd(Path.DirectorySeparatorChar) + Path.DirectorySeparatorChar;
                    foreach (ZipArchiveEntry entry in zip.Entries)
                    {
                        if (string.IsNullOrEmpty(entry.Name)) continue;
                        string destPath = Path.GetFullPath(Path.Combine(targetDir, entry.FullName.Replace('/', Path.DirectorySeparatorChar)));
                        if (!destPath.StartsWith(targetPrefix, StringComparison.OrdinalIgnoreCase)) continue;

                        string parent = Path.GetDirectoryName(destPath);
                        if (!Directory.Exists(parent)) Directory.CreateDirectory(parent);

                        string relNorm = entry.FullName.Replace('\\', '/');
                        // Preserva alterações locais do usuário em data.json e mescla SQLite coletanea.db sem perder edições
                        if (relNorm.Equals("data/data.json", StringComparison.OrdinalIgnoreCase) && File.Exists(destPath))
                            continue;

                        if (relNorm.Equals("data/coletanea.db", StringComparison.OrdinalIgnoreCase) && File.Exists(destPath))
                        {
                            string incPath = destPath + ".incoming";
                            entry.ExtractToFile(incPath, true);
                            SqliteHymnRepository.MergeIncomingDatabase(destPath, incPath, null);
                            try { File.Delete(incPath); } catch { }
                            continue;
                        }

                        entry.ExtractToFile(destPath, true);
                    }
                }
            }

            File.WriteAllText(stampFile, BundleVersion);
        }

        // =====================================================================
        // Suíte de auto-verificação em processo (EXE --self-test)
        // =====================================================================
        private static Dictionary<string, object> ParseMockHttpJson(string rawHttpResp)
        {
            int idx = (rawHttpResp ?? "").IndexOf("\r\n\r\n", StringComparison.Ordinal);
            string jsonBody = idx >= 0 ? rawHttpResp.Substring(idx + 4) : (rawHttpResp ?? "{}");
            JavaScriptSerializer js = new JavaScriptSerializer();
            js.MaxJsonLength = 32 * 1024 * 1024;
            return js.Deserialize<Dictionary<string, object>>(jsonBody) ?? new Dictionary<string, object>();
        }

        private static string DispatchMockHttp(ProjectionHttpServer srv, string method, string url, string remoteIp, Dictionary<string, string> headers, string body, bool isSse)
        {
            StringBuilder sb = new StringBuilder();
            sb.Append(method).Append(" ").Append(url).Append(" HTTP/1.1\r\n");
            sb.Append("Host: localhost:3000\r\n");
            if (headers != null)
            {
                foreach (KeyValuePair<string, string> kv in headers)
                    sb.Append(kv.Key).Append(": ").Append(kv.Value).Append("\r\n");
            }
            byte[] bodyBytes = string.IsNullOrEmpty(body) ? new byte[0] : Encoding.UTF8.GetBytes(body);
            if (bodyBytes.Length > 0)
                sb.Append("Content-Length: ").Append(bodyBytes.Length).Append("\r\n");
            sb.Append("\r\n");

            byte[] headBytes = Encoding.ASCII.GetBytes(sb.ToString());
            MemoryStream reqStream = new MemoryStream();
            reqStream.Write(headBytes, 0, headBytes.Length);
            if (bodyBytes.Length > 0) reqStream.Write(bodyBytes, 0, bodyBytes.Length);
            reqStream.Position = 0;

            DualMockStream dual = new DualMockStream(reqStream);
            srv.ProcessConnection(dual, remoteIp, isSse);
            return Encoding.UTF8.GetString(dual.WrittenBytes);
        }

        private class DualMockStream : Stream
        {
            private readonly MemoryStream _read;
            private readonly MemoryStream _write = new MemoryStream();
            public DualMockStream(MemoryStream readStream) { _read = readStream; }
            public byte[] WrittenBytes { get { return _write.ToArray(); } }
            public override bool CanRead { get { return true; } }
            public override bool CanSeek { get { return false; } }
            public override bool CanWrite { get { return true; } }
            public override long Length { get { return _read.Length; } }
            public override long Position { get { return _read.Position; } set { _read.Position = value; } }
            public override void Flush() { }
            public override int Read(byte[] buffer, int offset, int count) { return _read.Read(buffer, offset, count); }
            public override long Seek(long offset, SeekOrigin origin) { throw new NotSupportedException(); }
            public override void SetLength(long value) { throw new NotSupportedException(); }
            public override void Write(byte[] buffer, int offset, int count) { _write.Write(buffer, offset, count); }
        }

        private static void AssertTrue(bool cond, string msg)
        {
            if (!cond) throw new Exception("SELF-TEST ASSERT FAILED: " + msg);
        }

        private static int RunSelfTest()
        {
            try
            {
                Console.WriteLine("1) Verificando ícone Win32 e recurso app_icon.ico embutido no EXE...");
                Icon ico = Icon.ExtractAssociatedIcon(Assembly.GetExecutingAssembly().Location);
                AssertTrue(ico != null && ico.Width > 0 && ico.Height > 0, "Icone Win32 não encontrado no EXE");
                Icon traySmall = LoadEmbeddedAppIcon(SystemInformation.SmallIconSize);
                AssertTrue(traySmall != null && traySmall.Width > 0 && traySmall.Height > 0, "app_icon.ico SmallIconSize inválido");
                Icon trayCrisp = LoadEmbeddedAppIcon(new Size(32, 32));
                AssertTrue(trayCrisp != null && trayCrisp.Width == 32 && trayCrisp.Height == 32, "app_icon.ico 32x32 inválido");
                Icon winLarge = LoadEmbeddedAppIcon(new Size(48, 48));
                AssertTrue(winLarge != null && winLarge.Width == 48 && winLarge.Height == 48, "app_icon.ico 48x48 inválido");
                AssertTrue(MainForm.IsOwnNotifyIconEntry(@"C:\Apps\ProjecaoICM.exe", "Outro", @"C:\Apps\ProjecaoICM.exe"), "IsOwnNotifyIconEntry exact failed");
                AssertTrue(MainForm.IsOwnNotifyIconEntry(@"{6D809377}\ProjecaoICM\ProjecaoICM.exe", "Projeção ICM v3.0", @"C:\Apps\ProjecaoICM.exe"), "IsOwnNotifyIconEntry knownfolder failed");
                AssertTrue(!MainForm.IsOwnNotifyIconEntry(@"C:\Apps\AnyDesk.exe", "Projeção ICM v3.0", @"C:\Apps\ProjecaoICM.exe"), "IsOwnNotifyIconEntry false positive");
                Console.WriteLine("   PASS: Icones embutidos OK (Tray=" + trayCrisp.Width + "x" + trayCrisp.Height + ", Win=" + winLarge.Width + "x" + winLarge.Height + ")");

                Console.WriteLine("2) Verificando recurso app_bundle.zip e extração portátil (100% offline)...");
                string tempRoot = Path.Combine(Path.GetTempPath(), "projecao_icm_selftest_" + Guid.NewGuid().ToString("N"));
                try
                {
                    SqliteHymnRepository.ForceDataDirForTests = Path.Combine(tempRoot, "data");
                    ExtractEmbeddedBundle(tempRoot);
                    string[] requiredDeps = new string[] {
                        "index.html", "view.html", "obs.html", "controle.html",
                        "bible/acf.js", "bible/nvi.js",
                        "css/bootstrap.min.css", "css/fa-svg-with-js.css",
                        "css/reveal.css", "css/style.css", "css/view.css",
                        "js/jquery-3.3.1.min.js", "js/popper.min.js", "js/bootstrap.min.js",
                        "js/fontawesome-all.min.js", "js/reveal.js",
                        "js/bible.js", "js/core.js", "js/modules/storage.js", "js/modules/hymn_editor.js",
                        "fontes/fonts.css", "imagens/ProjecaoICM.ico", "imagens/madeira_bg.jpg"
                    };
                    for (int ri = 0; ri < requiredDeps.Length; ri++)
                    {
                        string depPath = Path.Combine(tempRoot, requiredDeps[ri].Replace('/', Path.DirectorySeparatorChar));
                        AssertTrue(File.Exists(depPath), "Dependência ausente no bundle: " + requiredDeps[ri]);
                    }
                    AssertTrue(!File.Exists(Path.Combine(tempRoot, "data", "coletanea.db")), "Bancos .db devem ficar fora do executável na pasta data/");

                    Console.WriteLine("   PASS: Bundle completo extraído e validado.");

                    Console.WriteLine("3) Testando servidor HTTP/SSE embutido em processo...");
                    using (ProjectionHttpServer srv = new ProjectionHttpServer(tempRoot, "4242", true))
                    {
                        string r1 = DispatchMockHttp(srv, "GET", "/api/info", "192.168.1.50", null, null, false);
                        AssertTrue(r1.StartsWith("HTTP/1.1 403"), "/api/info remoto deveria retornar 403");

                        string r2 = DispatchMockHttp(srv, "GET", "/api/info", "127.0.0.1", null, null, false);
                        AssertTrue(r2.StartsWith("HTTP/1.1 200") && r2.Contains("\"pin\":\"4242\"") && r2.Contains("\"commit\":"), "/api/info local invalido");

                        string rScrGet = DispatchMockHttp(srv, "GET", "/api/screens", "127.0.0.1", null, null, false);
                        AssertTrue(rScrGet.StartsWith("HTTP/1.1 200") && rScrGet.Contains("\"telaoScreenNumber\":"), "/api/screens GET falhou");

                        srv.PersistAppDataSettings = false;
                        string rScrPost = DispatchMockHttp(srv, "POST", "/api/screens", "127.0.0.1", null, "{\"telaoScreenNumber\":3}", false);
                        AssertTrue(rScrPost.StartsWith("HTTP/1.1 200") && rScrPost.Contains("\"telaoScreenNumber\":3"), "/api/screens POST falhou");
                        ServerSettings reloadedScr = ServerSettingsManager.LoadSettings(tempRoot, false);
                        AssertTrue(reloadedScr.TelaoScreenNumber == 3, "telaoScreenNumber deveria persistir em server_settings.json");
                        DispatchMockHttp(srv, "POST", "/api/screens", "127.0.0.1", null, "{\"telaoScreenNumber\":0}", false);

                        string rOpenTelao = DispatchMockHttp(srv, "POST", "/api/open-telao", "127.0.0.1", null, "{}", false);
                        AssertTrue(rOpenTelao.StartsWith("HTTP/1.1 200") && rOpenTelao.Contains("\"launched\":true"), "/api/open-telao falhou");

                        string r3 = DispatchMockHttp(srv, "GET", "/api/remote-check?pin=0000", "192.168.1.50", null, null, false);
                        AssertTrue(r3.StartsWith("HTTP/1.1 401"), "PIN errado deveria retornar 401");

                        string r4 = DispatchMockHttp(srv, "GET", "/api/remote-check?pin=4242", "192.168.1.50", null, null, false);
                        AssertTrue(r4.StartsWith("HTTP/1.1 200") && r4.Contains("\"ok\":true"), "PIN valido deveria retornar 200");

                        string rBlock1 = DispatchMockHttp(srv, "GET", "/server.js", "127.0.0.1", null, null, false);
                        AssertTrue(rBlock1.StartsWith("HTTP/1.1 403"), "server.js deveria estar bloqueado");

                        string rBlock2 = DispatchMockHttp(srv, "GET", "/../win.ini", "127.0.0.1", null, null, false);
                        AssertTrue(rBlock2.StartsWith("HTTP/1.1 403"), "Path traversal deveria estar bloqueado");

                        string rControle = DispatchMockHttp(srv, "GET", "/controle.html", "192.168.1.50", null, null, false);
                        AssertTrue(rControle.StartsWith("HTTP/1.1 200") && rControle.Contains("Controle ICM"), "controle.html falhou");

                        Dictionary<string, string> rangeHdr = new Dictionary<string, string> { { "Range", "bytes=0-31" } };
                        string rRange = DispatchMockHttp(srv, "GET", "/imagens/chaves-bis.png", "127.0.0.1", rangeHdr, null, false);
                        AssertTrue(rRange.StartsWith("HTTP/1.1 206") && rRange.Contains("Content-Range: bytes 0-31/"), "Range 206 falhou");

                        string rNoHost = DispatchMockHttp(srv, "POST", "/api/command", "192.168.1.50",
                            new Dictionary<string, string> { { "x-remote-pin", "4242" } }, "{\"type\":\"NEXT_SLIDE\"}", false);
                        AssertTrue(rNoHost.StartsWith("HTTP/1.1 503"), "Sem host deveria retornar 503");

                        // Conecta SSE Host + Remote e testa state/command/library/pin
                        string hostSseResp = DispatchMockHttp(srv, "GET", "/api/events?role=host", "127.0.0.1", null, null, true);
                        AssertTrue(hostSseResp.Contains("text/event-stream") && hostSseResp.Contains("event: remotes"), "SSE host falhou");

                        string remoteSseResp = DispatchMockHttp(srv, "GET", "/api/events?role=remote&pin=4242", "192.168.1.50", null, null, true);
                        AssertTrue(remoteSseResp.Contains("text/event-stream") && remoteSseResp.Contains("event: state"), "SSE remote falhou");

                        string rPostState = DispatchMockHttp(srv, "POST", "/api/state", "127.0.0.1", null, "{\"activeSlide\":4}", false);
                        AssertTrue(rPostState.StartsWith("HTTP/1.1 200"), "POST /api/state falhou");

                        string rCmd = DispatchMockHttp(srv, "POST", "/api/command", "192.168.1.50",
                            new Dictionary<string, string> { { "x-remote-pin", "4242" } }, "{\"type\":\"NEXT_SLIDE\"}", false);
                        AssertTrue(rCmd.StartsWith("HTTP/1.1 200"), "POST /api/command falhou");

                        string rLib = DispatchMockHttp(srv, "POST", "/api/library", "127.0.0.1", null, "{\"songs\":[{\"title\":\"Hino 1\"}]}", false);
                        AssertTrue(rLib.StartsWith("HTTP/1.1 200"), "POST /api/library falhou");
                        string rLibGet = DispatchMockHttp(srv, "GET", "/api/library?pin=4242", "192.168.1.50", null, null, false);
                        AssertTrue(rLibGet.StartsWith("HTTP/1.1 200") && rLibGet.Contains("Hino 1"), "GET /api/library falhou");

                        string rPin = DispatchMockHttp(srv, "POST", "/api/pin", "127.0.0.1", null, "{\"pin\":\"9191\",\"pinEnabled\":true}", false);
                        AssertTrue(rPin.StartsWith("HTTP/1.1 200") && rPin.Contains("9191"), "POST /api/pin falhou");
                        string rOld = DispatchMockHttp(srv, "GET", "/api/remote-check?pin=4242", "192.168.1.50", null, null, false);
                        AssertTrue(rOld.StartsWith("HTTP/1.1 401"), "PIN antigo deveria falhar");
                        string rNew = DispatchMockHttp(srv, "GET", "/api/remote-check?pin=9191", "192.168.1.50", null, null, false);
                        AssertTrue(rNew.StartsWith("HTTP/1.1 200"), "Novo PIN deveria funcionar");

                        // Testa logger de arquivo (5 dias) + rota /api/log + /favicon.ico + bloqueio server_settings.json
                        srv.PersistAppDataSettings = false;
                        string rFavicon = DispatchMockHttp(srv, "GET", "/favicon.ico", "127.0.0.1", null, null, false);
                        AssertTrue(rFavicon.StartsWith("HTTP/1.1 200"), "/favicon.ico deveria servir ProjecaoICM.ico");

                        string rPostLog = DispatchMockHttp(srv, "POST", "/api/log", "127.0.0.1", null, "{\"level\":\"ERROR\",\"category\":\"SELFTEST\",\"message\":\"Teste de gravacao\"}", false);
                        AssertTrue(rPostLog.StartsWith("HTTP/1.1 200"), "POST /api/log falhou");
                        AssertTrue(File.Exists(srv.Logger.LogPath) && File.ReadAllText(srv.Logger.LogPath).Contains("[SELFTEST] Teste de gravacao"), "Log não persistido em projecao_icm_log.txt");

                        // Simula PIN desativado persistido
                        string rPinDisable = DispatchMockHttp(srv, "POST", "/api/pin", "127.0.0.1", null, "{\"pinEnabled\":false}", false);
                        AssertTrue(rPinDisable.StartsWith("HTTP/1.1 200") && rPinDisable.Contains("\"pinEnabled\":false"), "Desativar PIN falhou");
                        ServerSettings loadedSettings = ServerSettingsManager.LoadSettings(tempRoot, false);
                        AssertTrue(!loadedSettings.PinEnabled, "PIN desativado deveria persistir em server_settings.json");

                        string rBlockSettings = DispatchMockHttp(srv, "GET", "/server_settings.json", "127.0.0.1", null, null, false);
                        AssertTrue(rBlockSettings.StartsWith("HTTP/1.1 403"), "server_settings.json deveria ficar bloqueado no HTTP");
                    }
                    Console.WriteLine("   PASS: Todas as rotas HTTP/SSE do executável validadas.");

                    Console.WriteLine("4) Testando gerador de QR Code offline nativo do EXE...");
                    int[,] qMat = OfflineQrGenerator.GenerateMatrix("http://192.168.1.10:3000/controle.html?pin=4242");
                    int qn = qMat.GetLength(0);
                    AssertTrue(qn >= 21 && qn == qMat.GetLength(1), "Matriz QR invalida");
                    AssertTrue(qMat[0, 0] == 1 && qMat[0, qn - 1] == 1 && qMat[qn - 1, 0] == 1 && qMat[3, 3] == 1, "Finder pattern QR invalido");
                    using (Bitmap qBmp = OfflineQrGenerator.RenderBitmap("http://192.168.1.10:3000/controle.html?pin=4242", 186))
                    {
                        AssertTrue(qBmp.Width >= 120 && qBmp.Width == qBmp.Height, "Bitmap QR invalido");
                        AssertTrue(qBmp.GetPixel(0, 0).R == 255 && qBmp.GetPixel(0, 0).G == 255, "Quiet zone QR deveria ser branca");
                    }
                    Console.WriteLine("   PASS: QR Code offline renderizado (" + qn + "x" + qn + " modulos).");

                    Console.WriteLine("5) Testando token criptografado, preservação de data.json e reciclagem de log (5 dias)...");
                    string decToken = SystemUpdater.DecryptEmbeddedToken();
                    using (SHA256 sha = SHA256.Create())
                    {
                        byte[] h = sha.ComputeHash(Encoding.UTF8.GetBytes(decToken));
                        StringBuilder hex = new StringBuilder();
                        foreach (byte b in h) hex.Append(b.ToString("x2"));
                        AssertTrue(string.Equals(hex.ToString(), "aee7d9d1c996c96069e8f1920ee67fd462cc81e256779b0a840aaa591cc5d259", StringComparison.OrdinalIgnoreCase), "SHA-256 do token descriptografado inválido");
                    }
                    AssertTrue(SystemUpdater.IsPreservedRelativePath("data/data.json"), "data/data.json deveria ser preservado");
                    AssertTrue(SystemUpdater.IsPreservedRelativePath("data/cias.db"), "data/cias.db deveria ser preservado");
                    AssertTrue(SystemUpdater.IsPreservedRelativePath("data/user_1.db"), "data/user_1.db deveria ser preservado");
                    AssertTrue(SystemUpdater.IsPreservedRelativePath("data/user_2.db"), "data/user_2.db deveria ser preservado");
                    AssertTrue(SystemUpdater.IsPreservedRelativePath("server_settings.json"), "server_settings.json deveria ser preservado");
                    AssertTrue(SystemUpdater.IsPreservedRelativePath("projecao_icm_log.txt"), "projecao_icm_log.txt deveria ser preservado");
                    AssertTrue(!SystemUpdater.IsPreservedRelativePath("index.html"), "index.html deve ser atualizável");

                    UpdateSelectionOptions selOnlyCias = new UpdateSelectionOptions { UpdateAppFiles = false, UpdateColetanea = false, UpdateCiasAnimada = true };
                    AssertTrue(!SystemUpdater.ShouldProcessUpdateEntry("index.html", selOnlyCias), "Update seletivo não deve atualizar index.html quando desmarcado");
                    AssertTrue(!SystemUpdater.ShouldProcessUpdateEntry("data/coletanea.db", selOnlyCias), "Update seletivo não deve atualizar coletanea.db quando desmarcado");
                    AssertTrue(SystemUpdater.ShouldProcessUpdateEntry("data/cias_part1.db", selOnlyCias), "Update seletivo deve atualizar cias_part1.db quando marcado");

                    string recycleLogDir = Path.Combine(tempRoot, "recycle_test");
                    SystemFileLogger expLogger = new SystemFileLogger(recycleLogDir);
                    Directory.CreateDirectory(recycleLogDir);
                    File.WriteAllText(expLogger.LogPath, "# ===== PROJECAO ICM v3.0 =====\r\n# LOG_CREATED_AT=" + DateTime.UtcNow.AddDays(-11).ToString("o") + "\r\n# RECYCLE_DAYS=10\r\nantigo\r\n", Encoding.UTF8);
                    bool recycled = expLogger.RecycleIfExpired();
                    AssertTrue(recycled && !File.ReadAllText(expLogger.LogPath).Contains("antigo"), "Log com > 10 dias deveria ser reciclado");

                    ServerSettingsManager.SaveSettings(tempRoot, 3155, false, false);
                    ServerSettings reRead = ServerSettingsManager.LoadSettings(tempRoot, false);
                    AssertTrue(reRead.Port == 3155 && !reRead.PinEnabled, "Persistência de porta e PIN falhou");

                    // Popula data/coletanea.db + cias_part1.db + cias_part2.db sintéticos no tempRoot isolado
                    SqliteHymnRepository.ForceDataDirForTests = Path.Combine(tempRoot, "data");
                    string tempColetanea = Path.Combine(tempRoot, "data", "coletanea.db");
                    SqliteHymnRepository seedRepo = new SqliteHymnRepository(tempRoot);
                    seedRepo.ImportOfficialHymnsList(new List<Dictionary<string, object>> {
                        new Dictionary<string, object> {
                            { "uid", "2027-001" }, { "number", "1" }, { "title", "001 - O SENHOR É O MEU PASTOR" },
                            { "slides", new List<Dictionary<string, object>> {
                                new Dictionary<string, object> {
                                    { "role", "verse" }, { "label", "" }, { "rawText", "O SENHOR É O MEU PASTOR" },
                                    { "renderedHtml", "O SENHOR É O MEU PASTOR" }, { "annotations", new List<object>() }
                                }
                            } }
                        }
                    }, "2027", false);

                    using (ProjectionHttpServer dbSrv = new ProjectionHttpServer(tempRoot, "4242", true))
                    {
                        dbSrv.PersistAppDataSettings = false;
                        string rCat = DispatchMockHttp(dbSrv, "GET", "/api/db/catalog", "127.0.0.1", null, null, false);
                        AssertTrue(rCat.StartsWith("HTTP/1.1 200") && rCat.Contains("Coletânea Principal"), "GET /api/db/catalog falhou");
                        string rDbFiles = DispatchMockHttp(dbSrv, "GET", "/api/db/files", "127.0.0.1", null, null, false);
                        AssertTrue(rDbFiles.StartsWith("HTTP/1.1 200") && rDbFiles.Contains("coletanea.db"), "GET /api/db/files falhou");

                        // Testa update incremental (preserva custom/editado, adiciona novo, remove ausente)
                        string incTestRoot = Path.Combine(tempRoot, "inc_test");
                        Directory.CreateDirectory(Path.Combine(incTestRoot, "data"));
                        SqliteHymnRepository.ForceDataDirForTests = Path.Combine(incTestRoot, "data");
                        SqliteHymnRepository incRepo = new SqliteHymnRepository(incTestRoot);
                        incRepo.ImportOfficialHymnsList(new List<Dictionary<string, object>> {
                            new Dictionary<string, object> {
                                { "uid", "2027-001" }, { "number", "1" }, { "title", "001 - O SENHOR É O MEU PASTOR" },
                                { "slides", new List<Dictionary<string, object>> { new Dictionary<string, object> { { "role", "verse" }, { "label", "" }, { "rawText", "O SENHOR É O MEU PASTOR" }, { "renderedHtml", "O SENHOR É O MEU PASTOR" }, { "annotations", new List<object>() } } } }
                            },
                            new Dictionary<string, object> {
                                { "uid", "u-new" }, { "number", "2" }, { "title", "002 - ADICIONADO" },
                                { "slides", new List<Dictionary<string, object>> { new Dictionary<string, object> { { "role", "verse" }, { "label", "" }, { "rawText", "NOVO HINO" }, { "renderedHtml", "NOVO HINO" }, { "annotations", new List<object>() } } } }
                            },
                            new Dictionary<string, object> {
                                { "uid", "u-custom" }, { "number", "3" }, { "title", "003 - OFICIAL NOVO" },
                                { "slides", new List<Dictionary<string, object>> { new Dictionary<string, object> { { "role", "verse" }, { "label", "" }, { "rawText", "VERSAO OFICIAL" }, { "renderedHtml", "VERSAO OFICIAL" }, { "annotations", new List<object>() } } } }
                            }
                        }, "2027", false);

                        SqliteHymnRepository.ForceDataDirForTests = Path.Combine(tempRoot, "data");
                        string incDbPath = Path.Combine(incTestRoot, "data", "coletanea.db");
                        seedRepo.ImportOfficialHymnsList(new List<Dictionary<string, object>> {
                            new Dictionary<string, object> {
                                { "uid", "u-custom" }, { "number", "3" }, { "title", "003 - OFICIAL ANTIGO" },
                                { "slides", new List<Dictionary<string, object>> { new Dictionary<string, object> { { "role", "verse" }, { "label", "" }, { "rawText", "VERSAO ANTIGA" }, { "renderedHtml", "VERSAO ANTIGA" }, { "annotations", new List<object>() } } } }
                            },
                            new Dictionary<string, object> {
                                { "uid", "u-del" }, { "number", "9" }, { "title", "009 - REMOVIDO" },
                                { "slides", new List<Dictionary<string, object>> { new Dictionary<string, object> { { "role", "verse" }, { "label", "" }, { "rawText", "PARA REMOVER" }, { "renderedHtml", "PARA REMOVER" }, { "annotations", new List<object>() } } } }
                            }
                        }, "2027", false);
                        Dictionary<string, object> custObj = seedRepo.GetHymn(0, "u-custom");
                        long custId = custObj != null ? Convert.ToInt64(custObj["id"]) : 0;
                        seedRepo.SaveHymn(new Dictionary<string, object> {
                            { "id", custId }, { "collectionId", 1 }, { "uid", "u-custom" }, { "title", "003 - EDITADO PELO USUARIO" },
                            { "slides", new List<Dictionary<string, object>> { new Dictionary<string, object> { { "role", "verse" }, { "rawText", "MINHA LETRA EDITADA" }, { "renderedHtml", "MINHA LETRA EDITADA" }, { "annotations", new List<object>() } } } }
                        });
                        DbMergeSummary incSum = SqliteHymnRepository.MergeIncomingDatabaseIncremental(tempColetanea, incDbPath, true, null);
                        AssertTrue(incSum.Ok && incSum.Added >= 1 && incSum.Removed >= 1 && incSum.Unchanged >= 1 && incSum.Preserved >= 1,
                            string.Format("Update incremental falhou nos contadores: ok={0} add={1} upd={2} rem={3} pres={4} unch={5} err={6}",
                                incSum.Ok, incSum.Added, incSum.Updated, incSum.Removed, incSum.Preserved, incSum.Unchanged, incSum.Error));
                        string rHymn = DispatchMockHttp(dbSrv, "GET", "/api/db/hymn?id=1", "127.0.0.1", null, null, false);
                        AssertTrue(rHymn.StartsWith("HTTP/1.1 200") && rHymn.Contains("\"slides\""), "GET /api/db/hymn falhou");
                        string saveBody = "{\"collectionId\":1,\"title\":\"999 - LOUVOR TESTE SQLITE\",\"slides\":[{\"role\":\"verse\",\"rawText\":\"LINHA 1\\nLINHA 2\",\"renderedHtml\":\"LINHA 1<br>LINHA 2\",\"annotations\":[{\"kind\":\"bis\",\"label\":\"BIS\",\"lineStart\":0,\"lineEnd\":1,\"small\":true}]}]}";
                        string rSave = DispatchMockHttp(dbSrv, "POST", "/api/db/hymn", "127.0.0.1", null, saveBody, false);
                        AssertTrue(rSave.StartsWith("HTTP/1.1 200") && rSave.Contains("LOUVOR TESTE SQLITE") && rSave.Contains("\"isCustomEdited\":true"), "POST /api/db/hymn falhou");
                        AssertTrue(File.Exists(Path.Combine(tempRoot, "data", "user_1.db")), "Novo louvor do usuário deveria gravar em data/user_1.db");
                        string rBlockDb = DispatchMockHttp(dbSrv, "GET", "/data/coletanea.db", "127.0.0.1", null, null, false);
                        AssertTrue(rBlockDb.StartsWith("HTTP/1.1 403"), "Acesso direto HTTP ao coletanea.db deveria retornar 403");
                        string rBlockUserDb = DispatchMockHttp(dbSrv, "GET", "/data/user_1.db", "127.0.0.1", null, null, false);
                        AssertTrue(rBlockUserDb.StartsWith("HTTP/1.1 403"), "Acesso direto HTTP ao user_1.db deveria retornar 403");

                        // Testa rotação automática de user_1.db -> user_2.db ao atingir limite configurado
                        SqliteHymnRepository shardRepo = new SqliteHymnRepository(tempRoot);
                        shardRepo.UserDbMaxBytes = 4096; // força limite baixo no teste isolado (em produção = 80MB)
                        shardRepo.SaveHymn(new Dictionary<string, object> {
                            { "collectionId", 1 }, { "title", "998 - LOUVOR SHARD 2" },
                            { "slides", new List<Dictionary<string, object>> {
                                new Dictionary<string, object> {
                                    { "role", "verse" }, { "rawText", "TESTE ROTACAO" },
                                    { "renderedHtml", "TESTE ROTACAO" }, { "annotations", new List<object>() }
                                }
                            } }
                        });
                        AssertTrue(File.Exists(Path.Combine(tempRoot, "data", "user_2.db")), "Rotação automática deveria criar data/user_2.db ao atingir limite");

                        // Testa cias_part1.db + cias_part2.db + /api/db/asset + proteção de /data/cias_part1.db
                        for (int pi = 1; pi <= 2; pi++)
                        {
                            string synthCiasPath = Path.Combine(tempRoot, "data", "cias_part" + pi + ".db");
                            IntPtr pCiasPath = SqliteNative.AllocUtf8(synthCiasPath);
                            IntPtr synthDb = IntPtr.Zero;
                            try
                            {
                                AssertTrue(SqliteNative.sqlite3_open_v2(pCiasPath, out synthDb, SqliteNative.SQLITE_OPEN_READWRITE | SqliteNative.SQLITE_OPEN_CREATE, IntPtr.Zero) == SqliteNative.SQLITE_OK, "Criar cias_part" + pi + ".db sintético falhou");
                                long hid = 100000L + pi;
                                string hsh = (pi == 1) ? "abcdef0123456789abcdef0123456789abcdef01" : "1234567890abcdef1234567890abcdef12345678";
                                string synthSql =
                                    "CREATE TABLE collections (id INTEGER PRIMARY KEY, slug TEXT, name TEXT, edition TEXT, is_primary INTEGER, sort_order INTEGER, updated_at TEXT);" +
                                    "CREATE TABLE hymns (id INTEGER PRIMARY KEY, collection_id INTEGER, uid TEXT, number TEXT, title TEXT, norm_title TEXT, slide_count INTEGER, has_chorus INTEGER, has_final INTEGER, has_repeats INTEGER, is_custom_edited INTEGER, source TEXT, sort_order INTEGER, updated_at TEXT);" +
                                    "CREATE TABLE hymn_slides (id INTEGER PRIMARY KEY AUTOINCREMENT, hymn_id INTEGER, slide_index INTEGER, slide_role TEXT, slide_label TEXT, raw_text TEXT, rendered_html TEXT, annotations_json TEXT, updated_at TEXT);" +
                                    "CREATE TABLE media_assets (hash TEXT PRIMARY KEY, mime_type TEXT, ext TEXT, data BLOB);" +
                                    "INSERT INTO collections VALUES (1001, 'coletanea-cias-animada', 'Coletânea CIAs (Animada)', 'cias-2027', 0, 1, 'now');" +
                                    "INSERT INTO hymns VALUES (" + hid + ", 1001, 'cia-teste-" + pi + "', '00" + pi + "', '00" + pi + " - CIA TESTE " + pi + "', '00" + pi + " cia teste " + pi + "', 1, 0, 0, 0, 0, 'pptx-cia-rich', " + pi + ", 'now');" +
                                    "INSERT INTO hymn_slides (hymn_id, slide_index, slide_role, slide_label, raw_text, rendered_html, annotations_json, updated_at) VALUES (" + hid + ", 0, 'rich', 'Animado', 'ALEGRIA DE JESUS', '<div class=\"rich-slide-canvas\"><img class=\"rich-el icm-anim-fadeIn\" src=\"/api/db/asset?hash=" + hsh + "\"/><div class=\"rich-lyrics-meta\" style=\"display:none\">ALEGRIA DE JESUS</div></div>', '[]', 'now');" +
                                    "INSERT INTO media_assets VALUES ('" + hsh + "', 'image/png', '.png', X'89504E47');";
                                IntPtr pSynthSql = SqliteNative.AllocUtf8(synthSql);
                                IntPtr pErr;
                                try
                                {
                                    AssertTrue(SqliteNative.sqlite3_exec(synthDb, pSynthSql, IntPtr.Zero, IntPtr.Zero, out pErr) == SqliteNative.SQLITE_OK, "Popular cias_part" + pi + ".db sintético falhou");
                                }
                                finally { Marshal.FreeHGlobal(pSynthSql); }
                            }
                            finally
                            {
                                Marshal.FreeHGlobal(pCiasPath);
                                if (synthDb != IntPtr.Zero) SqliteNative.sqlite3_close_v2(synthDb);
                            }
                        }

                        string rCatCias = DispatchMockHttp(dbSrv, "GET", "/api/db/catalog", "127.0.0.1", null, null, false);
                        AssertTrue(rCatCias.StartsWith("HTTP/1.1 200") && rCatCias.Contains("Coletânea CIAs (Animada)") && rCatCias.Contains("001 - CIA TESTE 1") && rCatCias.Contains("002 - CIA TESTE 2") && rCatCias.Contains("998 - LOUVOR SHARD 2"), "GET /api/db/catalog com multi-DB falhou");
                        string rHymnCia = DispatchMockHttp(dbSrv, "GET", "/api/db/hymn?id=100002", "127.0.0.1", null, null, false);
                        AssertTrue(rHymnCia.StartsWith("HTTP/1.1 200") && rHymnCia.Contains("rich-slide-canvas"), "GET /api/db/hymn para CIA parte 2 falhou");
                        string rAsset = DispatchMockHttp(dbSrv, "GET", "/api/db/asset?hash=1234567890abcdef1234567890abcdef12345678", "127.0.0.1", null, null, false);
                        AssertTrue(rAsset.StartsWith("HTTP/1.1 200") && rAsset.Contains("Content-Type: image/png"), "GET /api/db/asset na parte 2 falhou");
                        string rBlockCias = DispatchMockHttp(dbSrv, "GET", "/data/cias_part1.db", "127.0.0.1", null, null, false);
                        AssertTrue(rBlockCias.StartsWith("HTTP/1.1 403"), "Acesso direto HTTP ao cias_part1.db deveria retornar 403");

                        // Testa DB Coletânea CIAs Sem Animação (cias_sem_animacao.db)
                        string synthSemPath = Path.Combine(tempRoot, "data", "cias_sem_animacao.db");
                        IntPtr pSemPath = SqliteNative.AllocUtf8(synthSemPath);
                        IntPtr semDb = IntPtr.Zero;
                        try
                        {
                            AssertTrue(SqliteNative.sqlite3_open_v2(pSemPath, out semDb, SqliteNative.SQLITE_OPEN_READWRITE | SqliteNative.SQLITE_OPEN_CREATE, IntPtr.Zero) == SqliteNative.SQLITE_OK, "Criar cias_sem_animacao.db sintético falhou");
                            string semSql =
                                "CREATE TABLE collections (id INTEGER PRIMARY KEY, slug TEXT, name TEXT, edition TEXT, is_primary INTEGER, sort_order INTEGER, updated_at TEXT);" +
                                "CREATE TABLE hymns (id INTEGER PRIMARY KEY, collection_id INTEGER, uid TEXT, number TEXT, title TEXT, norm_title TEXT, slide_count INTEGER, has_chorus INTEGER, has_final INTEGER, has_repeats INTEGER, is_custom_edited INTEGER, source TEXT, sort_order INTEGER, updated_at TEXT);" +
                                "CREATE TABLE hymn_slides (id INTEGER PRIMARY KEY AUTOINCREMENT, hymn_id INTEGER, slide_index INTEGER, slide_role TEXT, slide_label TEXT, raw_text TEXT, rendered_html TEXT, annotations_json TEXT, updated_at TEXT);" +
                                "INSERT INTO collections VALUES (1002, 'coletanea-cias-sem-animacao', 'Coletânea CIAs (Sem Animação)', 'cias-2018', 0, 2, 'now');" +
                                "INSERT INTO hymns VALUES (150001, 1002, 'cia-sem-animacao:001', '1', '001 - MEU DEUS, MEU PAI', '001 meu deus meu pai', 1, 0, 0, 0, 0, 'pptx-cia-sem-animacao', 0, 'now');" +
                                "INSERT INTO hymn_slides (hymn_id, slide_index, slide_role, slide_label, raw_text, rendered_html, annotations_json, updated_at) VALUES (150001, 0, 'verse', '', 'MEU DEUS, MEU PAI', '<div class=\"verse-container\"><div class=\"verse-text\">MEU DEUS, MEU PAI</div></div>', '[]', 'now');";
                            IntPtr pSemSql = SqliteNative.AllocUtf8(semSql);
                            IntPtr pErr;
                            try { AssertTrue(SqliteNative.sqlite3_exec(semDb, pSemSql, IntPtr.Zero, IntPtr.Zero, out pErr) == SqliteNative.SQLITE_OK, "Popular cias_sem_animacao.db sintético falhou"); }
                            finally { Marshal.FreeHGlobal(pSemSql); }
                        }
                        finally
                        {
                            Marshal.FreeHGlobal(pSemPath);
                            if (semDb != IntPtr.Zero) SqliteNative.sqlite3_close_v2(semDb);
                        }
                        string rCatSem = DispatchMockHttp(dbSrv, "GET", "/api/db/catalog", "127.0.0.1", null, null, false);
                        AssertTrue(rCatSem.StartsWith("HTTP/1.1 200") && rCatSem.Contains("Coletânea CIAs (Sem Animação)") && rCatSem.Contains("001 - MEU DEUS, MEU PAI"), "GET /api/db/catalog sem cias_sem_animacao.db");
                        string rHymnSem = DispatchMockHttp(dbSrv, "GET", "/api/db/hymn?id=150001", "127.0.0.1", null, null, false);
                        AssertTrue(rHymnSem.StartsWith("HTTP/1.1 200") && rHymnSem.Contains("MEU DEUS, MEU PAI"), "GET /api/db/hymn para CIA sem animação falhou");

                        // Testa importação PPTX nativa (ZIP em memória com rightBrace + BIS + CORO)
                        byte[] samplePptx;
                        using (MemoryStream pms = new MemoryStream())
                        {
                            using (ZipArchive pzip = new ZipArchive(pms, ZipArchiveMode.Create, true))
                            {
                                string s1Xml = "<?xml version=\"1.0\" encoding=\"UTF-8\"?><p:sld xmlns:p=\"" + "http://schemas.openxmlformats.org/presentationml/2006/main" + "\" xmlns:a=\"" + "http://schemas.openxmlformats.org/drawingml/2006/main" + "\"><p:cSld><p:spTree><p:sp><p:txBody><a:p><a:r><a:t>999 - TESTE PPTX</a:t></a:r></a:p></p:txBody></p:sp><p:sp><p:spPr><a:xfrm><a:off x=\"1000\" y=\"1000000\"/><a:ext cx=\"5000000\" cy=\"2000000\"/></a:xfrm><a:prstGeom prst=\"rect\"/></p:spPr><p:txBody><a:p><a:r><a:rPr i=\"1\"><a:solidFill><a:srgbClr val=\"FFFF66\"/></a:solidFill></a:rPr><a:t>CORO</a:t></a:r></a:p><a:p><a:r><a:t>GLORIA A JESUS</a:t></a:r></a:p></p:txBody></p:sp><p:sp><p:spPr><a:xfrm><a:off x=\"6000000\" y=\"1900000\"/><a:ext cx=\"200000\" cy=\"1000000\"/></a:xfrm><a:prstGeom prst=\"rightBrace\"/></p:spPr></p:sp><p:sp><p:spPr><a:xfrm><a:off x=\"6300000\" y=\"2100000\"/><a:ext cx=\"600000\" cy=\"500000\"/></a:xfrm><a:prstGeom prst=\"rect\"/></p:spPr><p:txBody><a:p><a:r><a:t>BIS</a:t></a:r></a:p></p:txBody></p:sp></p:spTree></p:cSld></p:sld>";
                                ZipArchiveEntry se = pzip.CreateEntry("ppt/slides/slide1.xml");
                                using (StreamWriter sw = new StreamWriter(se.Open(), Encoding.UTF8)) sw.Write(s1Xml);
                            }
                            samplePptx = pms.ToArray();
                        }
                        string pptxJson = "{\"mode\":\"add_hymn\",\"collectionId\":1,\"fileName\":\"teste.pptx\",\"base64Data\":\"" + Convert.ToBase64String(samplePptx) + "\"}";
                        string rPptx = DispatchMockHttp(dbSrv, "POST", "/api/db/import-pptx", "127.0.0.1", null, pptxJson, false);
                        AssertTrue(rPptx.StartsWith("HTTP/1.1 200") && rPptx.Contains("\"importedCount\":1") && rPptx.Contains("999 - TESTE PPTX") && rPptx.Contains("chave-bis"), "POST /api/db/import-pptx falhou");

                        // Testa importação PPTX com startSlide=3 + keepAnimations=true + imagem embutida (add_compilation)
                        byte[] richPptx;
                        byte[] tinyPng = Convert.FromBase64String("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+ip1sAAAAASUVORK5CYII=");
                        using (MemoryStream rms = new MemoryStream())
                        {
                            using (ZipArchive rzip = new ZipArchive(rms, ZipArchiveMode.Create, true))
                            {
                                string nsP = "http://schemas.openxmlformats.org/presentationml/2006/main";
                                string nsA = "http://schemas.openxmlformats.org/drawingml/2006/main";
                                string nsR = "http://schemas.openxmlformats.org/officeDocument/2006/relationships";
                                string s1 = "<?xml version=\"1.0\" encoding=\"UTF-8\"?><p:sld xmlns:p=\"" + nsP + "\" xmlns:a=\"" + nsA + "\"><p:cSld><p:spTree><p:sp><p:txBody><a:p><a:r><a:t>CAPA IGNORADA</a:t></a:r></a:p></p:txBody></p:sp></p:spTree></p:cSld></p:sld>";
                                string s2 = "<?xml version=\"1.0\" encoding=\"UTF-8\"?><p:sld xmlns:p=\"" + nsP + "\" xmlns:a=\"" + nsA + "\" xmlns:r=\"" + nsR + "\"><p:cSld><p:spTree><p:sp><p:txBody><a:p><a:r><a:t>HINO ANIMADO 1</a:t><a:hlinkClick r:id=\"rId1\"/></a:r></a:p></p:txBody></p:sp></p:spTree></p:cSld></p:sld>";
                                string s2Rels = "<?xml version=\"1.0\" encoding=\"UTF-8\"?><Relationships xmlns=\"http://schemas.openxmlformats.org/package/2006/relationships\"><Relationship Id=\"rId1\" Type=\"http://schemas.openxmlformats.org/officeDocument/2006/relationships/slide\" Target=\"slide3.xml\"/></Relationships>";
                                string s3 = "<?xml version=\"1.0\" encoding=\"UTF-8\"?><p:sld xmlns:p=\"" + nsP + "\" xmlns:a=\"" + nsA + "\" xmlns:r=\"" + nsR + "\"><p:cSld><p:spTree><p:nvGrpSpPr><p:cNvPr id=\"1\" name=\"\"/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr/><p:pic><p:nvPicPr><p:cNvPr id=\"10\" name=\"Img\"/><p:cNvPicPr/><p:nvPr/></p:nvPicPr><p:blipFill><a:blip r:embed=\"rId1\"/></p:blipFill><p:spPr><a:xfrm><a:off x=\"0\" y=\"0\"/><a:ext cx=\"12192000\" cy=\"6858000\"/></a:xfrm></p:spPr></p:pic><p:sp><p:nvSpPr><p:cNvPr id=\"11\" name=\"Txt\"/><p:cNvSpPr/><p:nvPr/></p:nvSpPr><p:spPr><a:xfrm><a:off x=\"1000000\" y=\"1000000\"/><a:ext cx=\"6000000\" cy=\"2000000\"/></a:xfrm></p:spPr><p:txBody><a:p><a:r><a:t>DEUS É ALEGRIA</a:t></a:r></a:p></p:txBody></p:sp></p:spTree></p:cSld><p:timing><p:tnLst><p:par><p:cTn id=\"1\" nodeType=\"clickEffect\"><p:childTnLst><p:set><p:cBhvr><p:cTn id=\"2\" dur=\"1\"/><p:tgtEl><p:spTgt spid=\"11\"/></p:tgtEl></p:cBhvr></p:set></p:childTnLst></p:cTn></p:par></p:tnLst></p:timing></p:sld>";
                                string s3Rels = "<?xml version=\"1.0\" encoding=\"UTF-8\"?><Relationships xmlns=\"http://schemas.openxmlformats.org/package/2006/relationships\"><Relationship Id=\"rId1\" Type=\"http://schemas.openxmlformats.org/officeDocument/2006/relationships/image\" Target=\"../media/image1.png\"/></Relationships>";

                                using (StreamWriter sw = new StreamWriter(rzip.CreateEntry("ppt/slides/slide1.xml").Open(), Encoding.UTF8)) sw.Write(s1);
                                using (StreamWriter sw = new StreamWriter(rzip.CreateEntry("ppt/slides/slide2.xml").Open(), Encoding.UTF8)) sw.Write(s2);
                                using (StreamWriter sw = new StreamWriter(rzip.CreateEntry("ppt/slides/_rels/slide2.xml.rels").Open(), Encoding.UTF8)) sw.Write(s2Rels);
                                using (StreamWriter sw = new StreamWriter(rzip.CreateEntry("ppt/slides/slide3.xml").Open(), Encoding.UTF8)) sw.Write(s3);
                                using (StreamWriter sw = new StreamWriter(rzip.CreateEntry("ppt/slides/_rels/slide3.xml.rels").Open(), Encoding.UTF8)) sw.Write(s3Rels);
                                using (Stream imgS = rzip.CreateEntry("ppt/media/image1.png").Open()) imgS.Write(tinyPng, 0, tinyPng.Length);
                            }
                            richPptx = rms.ToArray();
                        }
                        string richJson = "{\"mode\":\"add_compilation\",\"collectionId\":1,\"startSlide\":3,\"keepAnimations\":true,\"fileName\":\"comp.pptx\",\"base64Data\":\"" + Convert.ToBase64String(richPptx) + "\"}";
                        string rRichComp = DispatchMockHttp(dbSrv, "POST", "/api/db/import-pptx", "127.0.0.1", null, richJson, false);
                        AssertTrue(rRichComp.StartsWith("HTTP/1.1 200") && rRichComp.Contains("\"importedCount\":1"), "POST /api/db/import-pptx add_compilation com startSlide=3 e keepAnimations=true falhou");
                        string rCatRich = DispatchMockHttp(dbSrv, "GET", "/api/db/catalog", "127.0.0.1", null, null, false);
                        AssertTrue(rCatRich.Contains("HINO ANIMADO 1") && !rCatRich.Contains("CAPA IGNORADA"), "Catálogo não deveria conter slide de capa antes do startSlide=3");

                        // Testa CRUD completo de Pasta + Louvor (criar, editar, renomear, excluir louvor e excluir pasta)
                        string rNewCol = DispatchMockHttp(dbSrv, "POST", "/api/db/collection", "127.0.0.1", null, "{\"name\":\"Pasta CRUD Teste\",\"edition\":\"user\"}", false);
                        AssertTrue(rNewCol.StartsWith("HTTP/1.1 200") && rNewCol.Contains("Pasta CRUD Teste"), "POST /api/db/collection falhou");
                        Dictionary<string, object> colRespObj = ParseMockHttpJson(rNewCol);
                        long crudColId = Convert.ToInt64(((Dictionary<string, object>)colRespObj["collection"])["id"]);

                        string rRenCol = DispatchMockHttp(dbSrv, "POST", "/api/db/collection/rename", "127.0.0.1", null, "{\"id\":" + crudColId + ",\"name\":\"Pasta CRUD Renomeada\"}", false);
                        AssertTrue(rRenCol.StartsWith("HTTP/1.1 200") && rRenCol.Contains("Pasta CRUD Renomeada"), "POST /api/db/collection/rename falhou");

                        string rCrudAdd = DispatchMockHttp(dbSrv, "POST", "/api/db/hymn", "127.0.0.1", null, "{\"collectionId\":" + crudColId + ",\"title\":\"Hino CRUD Original\",\"slides\":[{\"role\":\"verse\",\"rawText\":\"VERSO 1\",\"renderedHtml\":\"VERSO 1\",\"annotations\":[]}]}", false);
                        AssertTrue(rCrudAdd.StartsWith("HTTP/1.1 200") && rCrudAdd.Contains("Hino CRUD Original"), "Criar hino na pasta CRUD falhou");
                        Dictionary<string, object> hymnRespObj = ParseMockHttpJson(rCrudAdd);
                        long crudHymnId = Convert.ToInt64(((Dictionary<string, object>)hymnRespObj["hymn"])["id"]);

                        string rCrudEdit = DispatchMockHttp(dbSrv, "POST", "/api/db/hymn", "127.0.0.1", null, "{\"id\":" + crudHymnId + ",\"collectionId\":" + crudColId + ",\"title\":\"Hino CRUD Editado\",\"slides\":[{\"role\":\"verse\",\"rawText\":\"VERSO EDITADO\",\"renderedHtml\":\"VERSO EDITADO\",\"annotations\":[]}]}", false);
                        AssertTrue(rCrudEdit.StartsWith("HTTP/1.1 200") && rCrudEdit.Contains("Hino CRUD Editado") && rCrudEdit.Contains("VERSO EDITADO"), "Editar hino na pasta CRUD falhou");

                        string rCrudDelH = DispatchMockHttp(dbSrv, "POST", "/api/db/hymn/delete", "127.0.0.1", null, "{\"id\":" + crudHymnId + "}", false);
                        AssertTrue(rCrudDelH.StartsWith("HTTP/1.1 200") && rCrudDelH.Contains("\"deleted\":true"), "POST /api/db/hymn/delete falhou");
                        string rCrudGetGone = DispatchMockHttp(dbSrv, "GET", "/api/db/hymn?id=" + crudHymnId, "127.0.0.1", null, null, false);
                        AssertTrue(rCrudGetGone.StartsWith("HTTP/1.1 404"), "Hino excluído não deveria existir mais no banco");

                        // Cria segundo hino na mesma pasta e exclui a pasta inteira
                        string rCrudAdd2 = DispatchMockHttp(dbSrv, "POST", "/api/db/hymn", "127.0.0.1", null, "{\"collectionId\":" + crudColId + ",\"title\":\"Hino Orfao Pasta\",\"slides\":[{\"role\":\"verse\",\"rawText\":\"LINHA\",\"renderedHtml\":\"LINHA\",\"annotations\":[]}]}", false);
                        AssertTrue(rCrudAdd2.StartsWith("HTTP/1.1 200"), "Criar segundo hino para teste de exclusão de pasta falhou");
                        string rCrudDelCol = DispatchMockHttp(dbSrv, "POST", "/api/db/collection/delete", "127.0.0.1", null, "{\"id\":" + crudColId + "}", false);
                        AssertTrue(rCrudDelCol.StartsWith("HTTP/1.1 200") && rCrudDelCol.Contains("\"deleted\":true"), "POST /api/db/collection/delete falhou");
                        string rCatAfterDel = DispatchMockHttp(dbSrv, "GET", "/api/db/catalog", "127.0.0.1", null, null, false);
                        AssertTrue(!rCatAfterDel.Contains("Pasta CRUD Renomeada") && !rCatAfterDel.Contains("Hino Orfao Pasta"), "Pasta e hinos excluídos ainda apareceram em /api/db/catalog");
                    }
                    Console.WriteLine("   PASS: Updater seguro, banco SQLite (coletanea.db), importador PPTX, log 5 dias e configurações persistentes validados.");
                }
                finally
                {
                    SqliteHymnRepository.ForceDataDirForTests = null;
                    try { if (Directory.Exists(tempRoot)) Directory.Delete(tempRoot, true); } catch { }
                }
                Console.WriteLine("EXE SELF-TEST PASSED!");
                return 0;
            }
            catch (Exception ex)
            {
                Console.Error.WriteLine("EXE SELF-TEST FAILED: " + ex);
                return 1;
            }
        }
    }
}
