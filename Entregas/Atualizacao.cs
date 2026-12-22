using System.Diagnostics;
using System.IO.Compression;
using System.Security.Cryptography;
using System.Text.Json;

// Updates the app folder from the project's GitHub releases.
static class Atualizacao
{
    const string Api = "https://api.github.com/repos/cleyziz1/rota-entregas/releases/latest";
    const string Downloads = "https://github.com/cleyziz1/rota-entregas/releases/download/";
    const string Old = ".antigo";

    public static async Task<(Version version, string dir)?> Baixar(Version current, string root)
    {
        using var http = new HttpClient { Timeout = TimeSpan.FromMinutes(3) };
        http.DefaultRequestHeaders.UserAgent.ParseAdd("Rota");
        using var doc = JsonDocument.Parse(await http.GetStringAsync(Api));
        if (!Version.TryParse(doc.RootElement.GetProperty("tag_name").GetString()?.TrimStart('v'), out var version) || version <= current) return null;
        foreach (var asset in doc.RootElement.GetProperty("assets").EnumerateArray())
        {
            var url = asset.GetProperty("browser_download_url").GetString() ?? "";
            var digest = asset.TryGetProperty("digest", out var d) ? d.GetString() ?? "" : "";
            if (!url.StartsWith(Downloads) || !url.EndsWith("-win-x64.zip") || !digest.StartsWith("sha256:")) continue;
            if (asset.GetProperty("size").GetInt64() > 60_000_000) continue;
            var bytes = await http.GetByteArrayAsync(url);
            if (!Convert.ToHexString(SHA256.HashData(bytes)).Equals(digest[7..], StringComparison.OrdinalIgnoreCase)) throw new InvalidDataException("digest");
            if (Directory.Exists(root)) Directory.Delete(root, true);
            var dir = Path.Combine(root, version.ToString());
            using var zip = new ZipArchive(new MemoryStream(bytes));
            zip.ExtractToDirectory(dir);
            if (!File.Exists(Path.Combine(dir, "Entregas.exe")) || !File.Exists(Path.Combine(dir, "ui", "app.js"))) throw new InvalidDataException("zip");
            return (version, dir);
        }
        return null;
    }

    // Windows lets a running program's files be renamed, but not overwritten.
    public static void Trocar(string from, string app)
    {
        var done = new List<(string target, string? backup)>();
        try
        {
            foreach (var file in Directory.GetFiles(from, "*", SearchOption.AllDirectories))
            {
                var target = Path.Combine(app, Path.GetRelativePath(from, file));
                Directory.CreateDirectory(Path.GetDirectoryName(target)!);
                string? backup = null;
                if (File.Exists(target))
                {
                    backup = target + "." + Guid.NewGuid().ToString("N")[..8] + Old;
                    File.Move(target, backup);
                }
                done.Add((target, backup));
                File.Copy(file, target);
            }
        }
        catch
        {
            foreach (var (target, backup) in Enumerable.Reverse(done))
            {
                File.Delete(target);
                if (backup != null) File.Move(backup, target);
            }
            throw;
        }
    }

    public static void Limpar(string app)
    {
        foreach (var file in Directory.GetFiles(app, "*" + Old, SearchOption.AllDirectories))
            try { File.Delete(file); } catch { /* Still in use. The next start retries. */ }
    }

    // An older copy left in the tray would keep the new one from opening.
    public static bool FecharAnterior(Version current)
    {
        bool closed = false;
        using var me = Process.GetCurrentProcess();
        foreach (var other in Process.GetProcessesByName("Entregas"))
            using (other)
                try
                {
                    if (other.Id == me.Id || other.SessionId != me.SessionId || other.MainModule is not { } module) continue;
                    var info = module.FileVersionInfo;
                    if (new Version(info.FileMajorPart, info.FileMinorPart, info.FileBuildPart) >= current) continue;
                    other.Kill();
                    closed |= other.WaitForExit(8000);
                }
                catch { /* The process has already exited or belongs to another user. */ }
        return closed;
    }
}
