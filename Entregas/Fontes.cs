using Microsoft.Web.WebView2.Core;
using Microsoft.Web.WebView2.WinForms;
using System.Text.Json;

partial class Radar
{
    readonly HashSet<Loja> busy = [];
    // Keep at most three live maps, independent of the order-list scan.
    readonly Dictionary<(Loja store, string id), (WebView2 web, DateTime opened)> maps = [];
    readonly HashSet<WebView2> checking = [];
    void StopMap(Loja s, string? id = null)
    {
        foreach (var key in maps.Keys.Where(k => k.store == s && (id == null || k.id == id)).ToArray())
        {
            var m = maps[key];
            maps.Remove(key); Controls.Remove(m.web); m.web.Dispose();
        }
    }
    async Task CheckMap(Loja s, string id)
    {
        if (!maps.TryGetValue((s, id), out var m) || !checking.Add(m.web)) return;
        try
        {
            if (DateTime.UtcNow - m.opened > TimeSpan.FromSeconds(95)) { StopMap(s, id); return; }
            var result = await Read(m.web, s);
            if (m.web.IsDisposed || result is not JsonElement r || r.GetProperty("state").GetString() != "ok" || r.GetProperty("list").GetBoolean()) return;
            var items = r.GetProperty("items");
            if (items.GetArrayLength() != 1) return;
            Send(new { type = "live", store = s.Id, id, state = "ok", result });
            if (items[0].GetProperty("status").GetString() is "Entrega concluída" or "Cancelada") StopMap(s, id);
        }
        catch { /* The regular detail sync will retry after navigation. */ }
        finally { checking.Remove(m.web); }
    }
    WebView2 Browser() => new() { CreationProperties = new() { UserDataFolder = Path.Combine(dir, "Perfil") }, Size = new(1140, 810) };
    static async Task Init(WebView2 w)
    {
        await w.EnsureCoreWebView2Async();
        var c = w.CoreWebView2;
        c.NavigationStarting += (_, e) =>
        {
            if (e.Uri != "about:blank" && (!Uri.TryCreate(e.Uri, UriKind.Absolute, out var uri) || !Loja.PublicSite(uri))) e.Cancel = true;
        };
        c.Settings.IsPasswordAutosaveEnabled = false; c.Settings.IsWebMessageEnabled = false;
        c.Settings.AreHostObjectsAllowed = false; c.Settings.IsGeneralAutofillEnabled = false;
    }
    void Release(Loja s)
    {
        if (s.Web == null) return;
        Controls.Remove(s.Web); s.Web.Dispose(); s.Web = null;
    }
    // Also ingest the order view the user is looking at, including subsequent pages.
    async Task FollowOpenPage(Loja s, WebView2 w)
    {
        string? previous = null;
        while (!exit && !w.IsDisposed)
        {
            await Task.Delay(3000);
            if (exit || w.IsDisposed) return;
            try
            {
                if (w.Source == null || !s.Valid(w.Source.AbsoluteUri)) continue;
                if (await Read(w, s) is not JsonElement r || r.GetProperty("state").GetString() != "ok") continue;
                var json = r.GetRawText();
                if (json == previous) continue;
                previous = json;
                Send(new { type = "view", store = s.Id, result = r });
            }
            catch { /* Navigation can replace the document between reads. */ }
        }
    }
    async Task Login(Loja s, string url, string id)
    {
        bool custom = s.Id == "web";
        if (custom && !s.Valid(url)) { Send(new { type = "closed", store = s.Id }); return; }
        if (s.Login != null) { s.Login.Activate(); return; }
        var f = new Form() { Text = s.Nome + " • Rota", Size = new(1060, 790), StartPosition = FormStartPosition.CenterParent, Icon = Icon };
        s.Login = f;
        var top = new FlowLayoutPanel() { Dock = DockStyle.Top, AutoSize = true, BackColor = Color.FromArgb(32, 34, 58), Padding = new Padding(7), Font = new Font("Segoe UI", 10) };
        Button ActionButton(string title, bool primary)
        {
            var b = new Button
            {
                Text = title,
                AutoSize = true,
                Padding = new Padding(11, 4, 11, 4),
                FlatStyle = FlatStyle.Flat,
                UseVisualStyleBackColor = false,
                ForeColor = Color.FromArgb(31, 26, 58),
                BackColor = primary ? Color.FromArgb(255, 173, 139) : Color.White,
                Cursor = Cursors.Hand
            };
            b.FlatAppearance.BorderSize = 0;
            b.FlatAppearance.MouseOverBackColor = Color.FromArgb(232, 226, 255);
            b.FlatAppearance.MouseDownBackColor = Color.FromArgb(213, 202, 252);
            return b;
        }
        var btn = ActionButton("Voltar e sincronizar", true);
        var retry = ActionButton(custom ? "Link original" : "Meus pedidos", false);
        var label = new Label() { Text = "Aguarde…", AutoSize = true, ForeColor = Color.White, Padding = new Padding(6, 9, 2, 0) };
        top.Controls.AddRange([btn, retry, label]);
        var w = Browser(); w.Dock = DockStyle.Fill;
        f.Controls.Add(w); f.Controls.Add(top);
        btn.Click += (_, _) => f.Close();
        retry.Click += (_, _) => w.Source = new Uri(custom ? url : s.Url);
        void AddCapture(WebView2 page, FlowLayoutPanel bar, Label feedback)
        {
            var use = ActionButton("Usar esta página", false);
            bar.Controls.Add(use);
            use.Click += async (_, _) =>
            {
                var current = page.Source?.AbsoluteUri;
                if (current == null || !s.Valid(current)) { feedback.Text = "Abra o rastreio após entrar."; return; }
                try
                {
                    var result = await Read(page, s);
                    if (page.IsDisposed || page.Source?.AbsoluteUri != current) return;
                    if (result?.GetProperty("state").GetString() != "ok") { feedback.Text = "Abra o status de um pacote."; return; }
                    Send(new { type = "capture", store = s.Id, id, url = current, result });
                    f.Close();
                }
                catch { if (!page.IsDisposed) feedback.Text = "Tente novamente."; }
            };
        }
        if (custom) AddCapture(w, top, label);
        f.FormClosed += (_, _) => { s.Login = null; Send(new { type = "closed", store = s.Id }); };
        f.Show(this);
        try
        {
            await Init(w);
            if (custom)
            {
                w.CoreWebView2.DownloadStarting += (_, e) => e.Cancel = true;
                w.CoreWebView2.PermissionRequested += (_, e) => e.State = CoreWebView2PermissionState.Deny;
            }
            Popups(w, f, 0, custom ? AddCapture : null);
            w.SourceChanged += (_, _) => { label.Text = w.Source?.Host; f.Text = w.Source?.Host + " • Rota"; };
            w.NavigationCompleted += async (_, e) =>
            {
                try
                {
                    if (!e.IsSuccess) { label.Text = "Falha na conexão. Tente novamente."; return; }
                    await Task.Delay(4500);
                    if (w.IsDisposed || custom) return; if (w.Source == null || w.Source.Scheme == "about") { label.Text = "Página vazia. Se terminou o login, clique em Meus pedidos."; return; }
                    if (!s.Valid(w.Source.AbsoluteUri)) return;
                    var r = await Read(w, s);
                    if (r?.GetProperty("state").GetString() == "ok")
                        label.Text = s.Nome + "  •  Página reconhecida. Volte ao Rota.";
                    else if (r?.GetProperty("state").GetString() == "blank")
                        label.Text = "Página vazia. Clique em Meus pedidos para tentar novamente.";
                }
                catch { }
            };
            w.Source = new Uri(s.Valid(url) ? url : s.Url);
            if (!custom) _ = FollowOpenPage(s, w);
        }
        catch (Exception ex) { if (!f.IsDisposed) label.Text = ex.Message; }
    }
    void Popups(WebView2 w, Form parent, int depth, Action<WebView2, FlowLayoutPanel, Label>? capture)
    {
        w.CoreWebView2.NewWindowRequested += async (_, e) =>
        {
            using var def = e.GetDeferral(); e.Handled = true;
            if (depth > 2) return;
            var f = new Form() { Text = "Autenticação • " + parent.Text, Size = new(690, 770), StartPosition = FormStartPosition.CenterParent };
            try
            {
                var child = Browser(); child.Dock = DockStyle.Fill; f.Controls.Add(child); f.Show(parent);
                if (capture != null)
                {
                    var bar = new FlowLayoutPanel { Dock = DockStyle.Top, AutoSize = true };
                    var feedback = new Label { AutoSize = true };
                    capture(child, bar, feedback);
                    bar.Controls.Add(feedback);
                    f.Controls.Add(bar);
                }
                await Init(child); Popups(child, f, depth + 1, capture);
                child.SourceChanged += (_, _) => f.Text = "Autenticação • " + child.Source?.Host;
                child.CoreWebView2.WindowCloseRequested += (_, _) => f.Close();
                e.NewWindow = child.CoreWebView2;
            }
            catch { f.Close(); }
        };
    }
    async Task<JsonElement?> Read(WebView2 w, Loja s)
    {
        var u = w.Source;
        if (!s.Valid(u.AbsoluteUri)) return null;
        var json = await w.ExecuteScriptAsync(script + (s.Id == "web" ? "true" : "false") + ");})()").WaitAsync(TimeSpan.FromSeconds(6));
        if (w.IsDisposed || w.Source != u || json == "null") return null;
        using var doc = JsonDocument.Parse(json);
        return doc.RootElement.Clone();
    }
    async Task Navigate(WebView2 w, string url)
    {
        var t = new TaskCompletionSource<bool>(TaskCreationOptions.RunContinuationsAsynchronously);
        bool waitingForSite = false;
        void End(object? _, CoreWebView2NavigationCompletedEventArgs e)
        {
            if (e.WebErrorStatus == CoreWebView2WebErrorStatus.OperationCanceled) return;
            // Loggi may show an intermediate verification page, then navigate again.
            if (w.Source?.Host == "app.loggi.com" && (e.HttpStatusCode is 403 or 503))
            {
                waitingForSite = true;
                return;
            }
            t.TrySetResult(e.IsSuccess && e.HttpStatusCode < 400);
        }
        w.NavigationCompleted += End;
        try
        {
            w.CoreWebView2.Navigate(url);
            if (!await t.Task.WaitAsync(TimeSpan.FromSeconds(26))) throw new IOException("navigation");
        }
        catch (TimeoutException) when (waitingForSite) { throw new UnauthorizedAccessException(); }
        finally { if (!w.IsDisposed) w.NavigationCompleted -= End; }
    }
    async Task<string?> MapImage(WebView2 w, JsonElement box)
    {
        if (box.ValueKind != JsonValueKind.Object) return null;
        using var stream = new MemoryStream();
        await w.CoreWebView2.CapturePreviewAsync(CoreWebView2CapturePreviewImageFormat.Png, stream).WaitAsync(TimeSpan.FromSeconds(4));
        stream.Position = 0; using var bmp = new Bitmap(stream);
        int N(string key, int size) => (int)Math.Round(box.GetProperty(key).GetDouble() * size);
        var rect = Rectangle.Intersect(new(0, 0, bmp.Width, bmp.Height), new(N("x", bmp.Width), N("y", bmp.Height), N("w", bmp.Width), N("h", bmp.Height)));
        if (rect.Width < 100 || rect.Height < 85) return null;
        using var part = bmp.Clone(rect, bmp.PixelFormat); using var result = new MemoryStream();
        part.Save(result, System.Drawing.Imaging.ImageFormat.Jpeg);
        return "data:image/jpeg;base64," + Convert.ToBase64String(result.ToArray());
    }
    async Task Sync(Loja s, string url, string id)
    {
        if (exit) return;
        if (s.Login != null || !busy.Add(s)) { Send(new { type = "result", store = s.Id, state = "busy", id }); return; }
        string state = "error"; JsonElement? result = null; string? image = null;
        try
        {
            if ((id != "" || s.Id == "web") && !s.Valid(url)) { state = "unknown"; return; }
            var target = s.Valid(url) ? url : s.Url;
            if (s.Web == null)
            {
                var browser = Browser(); s.Web = browser; browser.TabStop = false; browser.Location = new Point(-1200, 0);
                Controls.Add(browser); browser.SendToBack(); ui.BringToFront();
                await Init(browser);
                browser.CoreWebView2.NewWindowRequested += (_, e) => e.Handled = true;
                browser.CoreWebView2.DownloadStarting += (_, e) => e.Cancel = true;
                browser.CoreWebView2.PermissionRequested += (_, e) => e.State = CoreWebView2PermissionState.Deny;
                browser.CoreWebView2.Settings.AreDefaultScriptDialogsEnabled = false;
            }
            var w = s.Web;
            if (w.IsDisposed) return;
            await Navigate(w, target);
            foreach (var delay in new[] { id == "" ? 1600 : 1900, 1700, 3200 })
            {
                await Task.Delay(delay);
                if (w.IsDisposed || exit) return;
                if (w.Source == null || !s.Valid(w.Source.AbsoluteUri))
                {
                    state = System.Text.RegularExpressions.Regex.IsMatch(w.Source?.GetLeftPart(UriPartial.Path) ?? "", @"(?i)(login|signin|auth\.|verification|captcha|accounts\.google)") ? "login" : "unknown"; continue;
                }
                result = await Read(w, s);
                state = result?.GetProperty("state").GetString() ?? "blank";
                if (state == "ok" && delay == 1900 && s.Id != "sh" && result is JsonElement ready && !ready.GetProperty("list").GetBoolean() && ready.GetProperty("items").EnumerateArray().Any(a => a.GetProperty("status").GetString() is "Saiu para entrega" or "Entrega prevista para hoje" && !a.TryGetProperty("driver", out _))) continue;
                // Shopee renders the tracking events after the order status.
                if (state == "ok" && delay != 3200 && s.Id == "sh" && id != "" && result is JsonElement order && !order.GetProperty("list").GetBoolean() && order.GetProperty("items").EnumerateArray().Any(a => a.GetProperty("status").GetString() is not ("Entrega concluída" or "Cancelada") && a.GetProperty("trail").GetArrayLength() == 0)) continue;
                if (state is "ok" or "login") break;
            }
            if (state == "ok" && id != "" && s.Id != "sh" && result is JsonElement r && !r.GetProperty("list").GetBoolean())
            {
                var items = r.GetProperty("items");
                if (items.GetArrayLength() == 1 && items[0].TryGetProperty("box", out var box) && !items[0].TryGetProperty("driver", out _))
                {
                    try { image = await MapImage(w, box); } catch { image = null; }
                }
            }
        }
        catch (UnauthorizedAccessException) { state = "login"; }
        catch { state = "error"; }
        finally
        {
            busy.Remove(s);
            if (state == "ok" && id != "" && s.Web != null && result is JsonElement page && !page.GetProperty("list").GetBoolean() && page.GetProperty("items").EnumerateArray().Any(a => a.TryGetProperty("driver", out _) || a.TryGetProperty("box", out var box) && box.ValueKind == JsonValueKind.Object))
            {
                StopMap(s, id);
                if (maps.Count >= 3)
                {
                    var oldest = maps.MinBy(pair => pair.Value.opened).Key;
                    StopMap(oldest.store, oldest.id);
                }
                maps[(s, id)] = (s.Web, DateTime.UtcNow); s.Web = null;
            }
            else { Release(s); if (id != "") StopMap(s, id); }
            Send(new { type = "result", store = s.Id, id, state, result, image });
        }
    }
}
