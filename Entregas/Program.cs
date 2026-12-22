using Microsoft.Web.WebView2.Core;
using Microsoft.Web.WebView2.WinForms;
using System.Text.Json;
using System.Text.RegularExpressions;
using System.Reflection;
using System.Diagnostics;
static class Program
{
    [STAThread]
    static void Main(string[] args)
    {
        var version = typeof(Program).Assembly.GetName().Version!;
        version = new Version(version.Major, version.Minor, version.Build);
        using var m = new Mutex(true, "RotaEntregasV2", out bool first);
        if (!first && (args.Contains("--atualizado") || Atualizacao.FecharAnterior(version)))
            try { first = m.WaitOne(TimeSpan.FromSeconds(20)); } catch (AbandonedMutexException) { first = true; }
        if (!first) { if (EventWaitHandle.TryOpenExisting("MostrarRotaV2", out var e)) e.Set(); return; }
        ApplicationConfiguration.Initialize(); Application.Run(new Radar(version, args.Contains("--atualizado"), args.Contains("--oculto")));
        if (Radar.Reabrir is { } next) { m.ReleaseMutex(); Process.Start(next); }
    }
}
class Loja(string id, string nome, string dominio, string inicio)
{
    public readonly string Id = id, Nome = nome, Domain = dominio, Url = inicio;
    public WebView2? Web;
    public Form? Login;
    public static bool PublicSite(Uri u) =>
        u.Scheme == "https" && u.IsDefaultPort && u.UserInfo == "" &&
        u.HostNameType == UriHostNameType.Dns && !u.IsLoopback &&
        u.IdnHost.Contains('.') && !Regex.IsMatch(u.IdnHost, @"(?i)\.(local|localhost|internal|lan)\.?$");
    public bool Valid(string url)
    {
        if (!Uri.TryCreate(url, UriKind.Absolute, out var u) || u.Scheme != "https" || !u.IsDefaultPort || u.UserInfo != "" || url.Length > 2048) return false;
        if (Id == "web") return PublicSite(u) &&
            !Regex.IsMatch(url, @"(?i)(?:^|[/?#&.=])(password|signin|login|sessionid|oauth|signout|logout|access_token|refresh_token|id_token)(?:[/?#&.=]|$)");
        if (!(u.Host == Domain || u.Host.EndsWith("." + Domain, StringComparison.Ordinal))) return false;
        return Regex.IsMatch(u.AbsolutePath, @"(?i)^/(?:post-purchase/my-purchases/|my_purchases/|purchases/|compras|user/purchase|gp/(?:your-account/|css/|aw/|yourstore/)|your-orders|your-account/|progress-tracker|tracking/|order-details|ship-track|shipment/|rastreio/|envios/|delivery/|hz/your-orders)") && !Regex.IsMatch(url, @"(?i)(password|signin|login|sessionid|oauth|signout|logout)");
    }
}
partial class Radar : Form
{
    readonly string dir = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "RadarEntregas");
    readonly WebView2 ui = new() { Dock = DockStyle.Fill };
    readonly NotifyIcon icon = new() { Text = "Rota • Minhas entregas" };
    readonly EventWaitHandle abrir = new(false, EventResetMode.AutoReset, "MostrarRotaV2");
    readonly System.Windows.Forms.Timer timer = new() { Interval = 1000 };
    readonly Loja[] stores = [
       new("ml","Mercado Livre","mercadolivre.com.br","https://myaccount.mercadolivre.com.br/purchases/list/"),
    new("am","Amazon","amazon.com.br","https://www.amazon.com.br/gp/your-account/order-history"),
    new("sh","Shopee","shopee.com.br","https://shopee.com.br/user/purchase"),
    new("web","Outros sites","","")
    ];
    readonly string script;
    bool exit, ready;
    // Windows shows one balloon at a time, so queue them.
    readonly Queue<(string title, string text, string id)> notices = [];
    DateTime lastNotice; string noticeId = "";
    public static ProcessStartInfo? Reabrir;
    readonly Version version;
    (Version version, string dir)? update;
    bool checkingUpdate, hidden;
    DateTime nextCheck = DateTime.UtcNow.AddSeconds(25), hiddenAt = DateTime.UtcNow;
    public Radar(Version version, bool updated, bool startHidden)
    {
        this.version = version; hidden = startHidden;
        if (hidden) { Opacity = 0; ShowInTaskbar = false; }
        try { Atualizacao.Limpar(AppContext.BaseDirectory); } catch { }
        if (updated) notices.Enqueue(("Rota atualizado", "Você está usando a versão " + version + ".", ""));
        Directory.CreateDirectory(dir);
        using var reader = new StreamReader(Assembly.GetExecutingAssembly().GetManifestResourceStream("Entregas.monitor.js")!);
        script = "(()=>{" + reader.ReadToEnd() + "\nreturn ler(";
        Text = "Rota • Minhas entregas"; Size = new(1290, 850); MinimumSize = new(800, 610);
        StartPosition = FormStartPosition.CenterScreen; BackColor = Color.FromArgb(246, 246, 250);
        Icon = Icon.ExtractAssociatedIcon(Application.ExecutablePath); icon.Icon = Icon; icon.Visible = true;
        icon.ContextMenuStrip = new ContextMenuStrip();
        icon.ContextMenuStrip.Items.Add("Abrir Rota", null, (_, _) => Mostrar());
        icon.ContextMenuStrip.Items.Add("Sincronizar", null, (_, _) => Send(new { type = "refresh" }));
        icon.ContextMenuStrip.Items.Add("Sair", null, (_, _) => Quit());
        icon.DoubleClick += (_, _) => Mostrar(); icon.BalloonTipClicked += (_, _) => Mostrar(noticeId);
        FormClosing += (_, e) => { if (!exit && e.CloseReason == CloseReason.UserClosing) { e.Cancel = true; Ocultar(); } };
        FormClosed += (_, _) => { exit = true; timer.Stop(); icon.Dispose(); abrir.Dispose(); };
        Controls.Add(ui);
        Shown += async (_, _) =>
        {
            try
            {
                ui.CreationProperties = new() { UserDataFolder = Path.Combine(dir, "Painel") };
                await ui.EnsureCoreWebView2Async();
                var core = ui.CoreWebView2;
                core.SetVirtualHostNameToFolderMapping("rota.local", Path.Combine(AppContext.BaseDirectory, "ui"), CoreWebView2HostResourceAccessKind.Deny);
                core.Settings.AreDefaultContextMenusEnabled = false; core.Settings.AreDevToolsEnabled = false; core.Settings.IsStatusBarEnabled = false;
                core.NewWindowRequested += (_, e) => { e.Handled = true; if (e.Uri == "https://www.openstreetmap.org/copyright") Process.Start(new ProcessStartInfo(e.Uri) { UseShellExecute = true }); };
                core.NavigationStarting += (_, e) => { if (!e.Uri.StartsWith("https://rota.local/")) e.Cancel = true; };
                core.WebMessageReceived += (_, e) => { if (e.Source == "https://rota.local/index.html") Message(e.WebMessageAsJson); };
                core.ProcessFailed += (_, _) => { if (!exit) ui.Reload(); };
                ui.Source = new Uri("https://rota.local/index.html");
                await Task.Delay(8000);
                if (!ready && !exit) Failure("O painel não iniciou. Reabra o Rota para tentar novamente.");
            }
            catch (Exception ex) { Failure(ex.Message); }
        };
        int ticks = 0;
        timer.Tick += (_, _) => { if (abrir.WaitOne(0)) Mostrar(); ShowNotice(); UpdateTick(); if (++ticks % 3 == 0) { Send(new { type = "tick" }); foreach (var key in maps.Keys.ToArray()) _ = CheckMap(key.store, key.id); } };
        timer.Start();
    }
    void Failure(string msg) { if (!exit) MessageBox.Show(this, msg, "Rota", MessageBoxButtons.OK, MessageBoxIcon.Warning); }
    void Ocultar() { hiddenAt = DateTime.UtcNow; Hide(); }
    void UpdateTick()
    {
        if (DateTime.UtcNow >= nextCheck) _ = Verificar(false);
        // Install by itself only while nobody is using the window.
        if (update != null && ready && !Visible && notices.Count == 0 && DateTime.UtcNow - hiddenAt > TimeSpan.FromSeconds(60) && stores.All(s => s.Login == null)) Atualizar(true);
    }
    async Task Verificar(bool asked)
    {
        if (checkingUpdate) return;
        checkingUpdate = true; nextCheck = DateTime.UtcNow.AddHours(6);
        string state = "current";
        try
        {
            update ??= await Atualizacao.Baixar(version, Path.Combine(dir, "Atualizacao"));
            if (update != null) state = "ready";
        }
        catch { state = "error"; }
        finally { checkingUpdate = false; }
        if (asked || update != null) Send(new { type = "update", state, version = update?.version.ToString() });
    }
    void Atualizar(bool background)
    {
        if (update is not { } next) return;
        try { Atualizacao.Trocar(next.dir, AppContext.BaseDirectory); }
        catch
        {
            update = null; nextCheck = DateTime.UtcNow.AddHours(6);
            Send(new { type = "update", state = "failed" });
            return;
        }
        Reabrir = new ProcessStartInfo(Path.Combine(AppContext.BaseDirectory, "Entregas.exe"), background ? "--atualizado --oculto" : "--atualizado") { UseShellExecute = false };
        Quit();
    }
    void Mostrar(string id = "") { hidden = false; Opacity = 1; ShowInTaskbar = true; Show(); WindowState = FormWindowState.Normal; Activate(); Send(new { type = "shown", id }); }
    void ShowNotice()
    {
        if (exit || notices.Count == 0 || DateTime.UtcNow - lastNotice < TimeSpan.FromSeconds(7)) return;
        var n = notices.Dequeue();
        lastNotice = DateTime.UtcNow; noticeId = n.id;
        icon.ShowBalloonTip(9000, n.title, n.text, ToolTipIcon.Info);
    }
    void Quit() { exit = true; Close(); }
    void Send(object value) { if (ready && !exit && !ui.IsDisposed) ui.CoreWebView2.PostWebMessageAsJson(JsonSerializer.Serialize(value)); }
    void Message(string json)
    {
        try
        {
            using var doc = JsonDocument.Parse(json); var o = doc.RootElement;
            string Val(string n) => o.TryGetProperty(n, out var a) ? a.GetString()?.Trim() ?? "" : "";
            var s = stores.FirstOrDefault(x => x.Id == Val("store"));
            switch (Val("action"))
            {
                case "ready":
                    ready = true; Send(new { type = "start", version = version.ToString(), update = update?.version.ToString() });
                    if (hidden) { hidden = false; Hide(); Opacity = 1; ShowInTaskbar = true; }
                    break;
                case "checkUpdate": _ = Verificar(true); break;
                case "applyUpdate": BeginInvoke(() => Atualizar(false)); break;
                case "hide": Ocultar(); break;
                case "exit": BeginInvoke(Quit); break;
                case "notify":
                    var msg = Val("message"); var title = Val("title");
                    if (title == "") title = "Rota • " + (s?.Nome ?? "Aviso de teste");
                    if (msg.Length > 0) { notices.Enqueue((title[..Math.Min(60, title.Length)], msg[..Math.Min(230, msg.Length)], Val("id"))); ShowNotice(); }
                    break;
                case "login" when s != null: _ = Login(s, Val("url"), Val("id")); break;
                case "sync" when s != null: _ = Sync(s, Val("url"), Val("id")); break;
                case "pause" when s != null: Release(s); StopMap(s); break;
                case "stopMap" when s != null: StopMap(s, Val("id")); break;
                case "validate":
                    var url = Val("url"); var source = stores.FirstOrDefault(x => x.Valid(url));
                    Send(new { type = "validated", store = source?.Id, url }); break;
            }
        }
        catch (Exception ex) { Failure(ex.Message); }
    }
}
