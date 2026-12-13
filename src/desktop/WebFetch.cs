using System;
using System.IO;
using System.Linq;
using System.Net;
using System.Net.Sockets;
using System.Text;
using System.Text.RegularExpressions;
using System.Threading;
using System.Threading.Tasks;

namespace ReadCraft {
    // All untrusted URLs, redirects and image requests must go through this boundary.
    internal static class WebFetch {
        static bool PublicAddress(IPAddress ip) {
            if (ip.IsIPv4MappedToIPv6) ip = ip.MapToIPv4();
            if (IPAddress.IsLoopback(ip)) return false;
            var b = ip.GetAddressBytes();
            if (ip.AddressFamily == AddressFamily.InterNetworkV6)
                return (b[0] & 0xe0) == 0x20 && !(b[0] == 0x20 &&
                    (b[1] == 2 || (b[1] == 1 && b[2] == 13 && b[3] == 184)));
            if (b.Length != 4) return false;
            switch (b[0]) {
                case 0: case 10: case 127: return false;
                case 100: return b[1] < 64 || b[1] > 127;
                case 169: return b[1] != 254;
                case 172: return b[1] < 16 || b[1] > 31;
                case 192: return b[1] != 168 && !(b[1] == 0 && (b[2] == 0 || b[2] == 2)) && !(b[1] == 88 && b[2] == 99);
                case 198: return b[1] != 18 && b[1] != 19 && !(b[1] == 51 && b[2] == 100);
                case 203: return b[1] != 0 || b[2] != 113;
                default: return b[0] < 224;
            }
        }

        static async Task Validate(Uri uri, CancellationToken token) {
            if ((uri.Scheme != "http" && uri.Scheme != "https") || !uri.IsDefaultPort ||
                uri.UserInfo.Length > 0 || uri.IsLoopback || uri.IsUnc)
                throw new InvalidDataException("仅允许使用标准端口的公开 HTTP 或 HTTPS 文章链接。");
            var host = uri.IdnHost.TrimEnd('.');
            IPAddress literal;
            if (IPAddress.TryParse(host, out literal)) {
                if (PublicAddress(literal)) return;
            } else if (host.Contains(".") && !Regex.IsMatch(host, @"\.(local|home|lan|localhost|internal|invalid)$", RegexOptions.IgnoreCase)) {
                var lookup = Dns.GetHostAddressesAsync(host);
                if (await Task.WhenAny(lookup, Task.Delay(9000, token)) != lookup)
                    throw new TimeoutException("网站域名解析超时，请检查网络后重试。");
                var ips = await lookup;
                if (ips.Length > 0 && ips.All(PublicAddress)) return;
            }
            throw new InvalidDataException("为保护本机安全，不能访问本机或非公开网络地址。");
        }

        static string ImageMime(byte[] b) {
            if (b.Length >= 12) {
                if (b[0] == 0xff && b[1] == 0xd8 && b[2] == 0xff) return "image/jpeg";
                if (b[0] == 137 && b[1] == 80 && b[2] == 78 && b[3] == 71) return "image/png";
                var sig = Encoding.ASCII.GetString(b, 0, 12);
                if (sig.StartsWith("GIF8")) return "image/gif";
                if (sig.StartsWith("RIFF") && sig.EndsWith("WEBP")) return "image/webp";
                if (sig.EndsWith("ftypavif")) return "image/avif";
            }
            throw new InvalidDataException("不支持该图片格式。");
        }

        static string Html(byte[] bytes, string contentType) {
            var m = Regex.Match(contentType + " " + Encoding.ASCII.GetString(bytes, 0, Math.Min(3072, bytes.Length)),
                @"charset\s*=\s*['""]?([\w.-]+)", RegexOptions.IgnoreCase);
            var encoding = Encoding.UTF8;
            if (m.Success) {
                try {
                    var en = Encoding.GetEncoding(m.Groups[1].Value);
                    if (en.CodePage != 65000) encoding = en;
                } catch (ArgumentException) {}
            }
            using (var reader = new StreamReader(new MemoryStream(bytes), encoding, true)) return reader.ReadToEnd();
        }

        internal static async Task<object> Get(string raw, bool image, CancellationToken cancel) {
            Uri url;
            if (string.IsNullOrWhiteSpace(raw) || raw.Length > 8192 || !Uri.TryCreate(raw, UriKind.Absolute, out url))
                throw new InvalidDataException("链接无效，请输入完整的 HTTP 或 HTTPS 网址。");
            using (var timer = CancellationTokenSource.CreateLinkedTokenSource(cancel)) {
                timer.CancelAfter(image ? 12000 : 30000);
                var token = timer.Token;
                try {
                    for (int i = 0; i <= 5; i++) {
                        await Validate(url, token);
                        token.ThrowIfCancellationRequested();
                        var req = WebRequest.CreateHttp(url);
                        req.AllowAutoRedirect = false;
                        req.AutomaticDecompression = DecompressionMethods.GZip | DecompressionMethods.Deflate;
                        req.UserAgent = "ReadCraft/1.0.0 (Windows; English article reader)";
                        req.Accept = image ? "image/webp,image/png,image/jpeg,image/*" : "text/html,application/xhtml+xml";
                        req.Headers[HttpRequestHeader.AcceptLanguage] = "en-US,en;q=0.9";
                        req.UseDefaultCredentials = false;
                        req.CookieContainer = null;
                        // Check the actual destination too when connecting directly.
                        if (req.Proxy == null || req.Proxy.IsBypassed(url))
                            req.ServicePoint.BindIPEndPointDelegate = (service, remote, count) => {
                                if (!PublicAddress(remote.Address)) throw new WebException("Blocked non-public address.");
                                return null;
                            };
                        using (token.Register(req.Abort))
                        using (var res = (HttpWebResponse)await req.GetResponseAsync()) {
                            int status = (int)res.StatusCode;
                            if (status >= 300 && status <= 399) {
                                Uri next;
                                if (!Uri.TryCreate(url, res.Headers["Location"], out next) ||
                                    (url.Scheme == "https" && next.Scheme != "https"))
                                    throw new InvalidDataException("网页重定向无效或不安全。");
                                url = next;
                                continue;
                            }
                            if (!image && !Regex.IsMatch(res.ContentType, @"^(text/html|application/xhtml\+xml)\b", RegexOptions.IgnoreCase))
                                throw new InvalidDataException("这个链接没有返回 HTML 网页，请使用文章的原始网址。");
                            int limit = (image ? 6 : 5) * 1024 * 1024;
                            using (var body = res.GetResponseStream())
                            using (var buffer = new MemoryStream()) {
                                var chunk = new byte[32768];
                                int len;
                                while ((len = await body.ReadAsync(chunk, 0, chunk.Length, token)) > 0) {
                                    if (buffer.Length + len > limit) throw new InvalidDataException("网页或图片过大。请改用粘贴正文。");
                                    buffer.Write(chunk, 0, len);
                                }
                                var data = buffer.ToArray();
                                if (image) return new { image = "data:" + ImageMime(data) + ";base64," + Convert.ToBase64String(data) };
                                return new { url = url.AbsoluteUri, html = Html(data, res.ContentType) };
                            }
                        }
                    }
                    throw new InvalidDataException("网页重定向过多，请检查原文地址。");
                } catch (WebException ex) {
                    using (var res = ex.Response as HttpWebResponse) {
                        if (res != null) {
                            int status = (int)res.StatusCode;
                            if (status == 401 || status == 402 || status == 403 || status == 451)
                                throw new InvalidDataException("网站限制了访问（HTTP " + status + "）。ReadCraft 不会绕过登录、订阅或地区限制。");
                            if (status == 429) throw new InvalidDataException("网站暂时限制请求频率，请稍后重试。");
                            throw new InvalidDataException("网站返回 HTTP " + status + "，请检查链接或稍后重试。");
                        }
                        if (token.IsCancellationRequested) throw new OperationCanceledException();
                        if (ex.Status == WebExceptionStatus.TrustFailure || ex.Status == WebExceptionStatus.SecureChannelFailure)
                            throw new InvalidDataException("无法验证网站的安全连接。");
                        throw new InvalidDataException("连接网站失败，请检查网络、系统代理和文章链接。" +
                            "（" + ex.Status + "）", ex);
                    }
                } catch (SocketException) {
                    throw new InvalidDataException("找不到该网站，请检查域名和网络连接。");
                }
            }
        }
    }
}
