using System;
using System.IO;
using System.Text.RegularExpressions;
using System.Threading.Tasks;
using System.Windows.Forms;
using Microsoft.Web.WebView2.Core;

namespace ReadCraft {
    internal static class PdfWriter {
        internal static string FileName(string title) {
            var name = Regex.Replace(title ?? "", @"[\\/:*?""<>|\p{Cc}\p{Cf}]", " ").Trim();
            name = Regex.Replace(name, @"\s+", " ").TrimEnd('.', ' ');
            name = Regex.Replace(name, @"\.pdf$", "", RegexOptions.IgnoreCase);
            if (name.Length > 118) name = name.Substring(0, char.IsHighSurrogate(name[117]) ? 117 : 118).TrimEnd('.', ' ');
            if (Regex.IsMatch(name, @"^(CON|PRN|AUX|NUL|COM[0-9]|LPT[0-9])(\.|$)", RegexOptions.IgnoreCase)) name = "_" + name;
            return (name.Length == 0 ? "ReadCraft" : name) + ".pdf";
        }

        internal static async Task<object> Export(Form owner, CoreWebView2 core, string title) {
            string path;
#if TEST
            path = Path.Combine(Program.Root, "pdfs", FileName(title));
#else
            using (var dlg = new SaveFileDialog {
                Title = "将文章导出为 PDF", Filter = "PDF 文件 (*.pdf)|*.pdf", FileName = FileName(title),
                DefaultExt = "pdf", AddExtension = true, RestoreDirectory = true, OverwritePrompt = true,
                CheckPathExists = true, ValidateNames = true
            }) {
                if (dlg.ShowDialog(owner) != DialogResult.OK) return new { cancelled = true };
                path = dlg.FileName;
            }
#endif
            if (!string.Equals(Path.GetExtension(path), ".pdf", StringComparison.OrdinalIgnoreCase))
                throw new InvalidDataException("请以 .pdf 作为文件扩展名。");
            string temp = Path.Combine(Path.GetDirectoryName(path), ".readcraft-" + Guid.NewGuid().ToString("N") + ".pdf");
            try {
                var print = core.Environment.CreatePrintSettings();
                print.ShouldPrintBackgrounds = true;
                print.ShouldPrintHeaderAndFooter = false;
                print.PageWidth = 210 / 25.4;
                print.PageHeight = 297 / 25.4;
                print.MarginLeft = print.MarginRight = print.MarginTop = print.MarginBottom = 0;
                print.ScaleFactor = 1;
                if (!await core.PrintToPdfAsync(temp, print) || !File.Exists(temp) || new FileInfo(temp).Length < 100)
                    throw new IOException("PDF 渲染没有完成。");
                if (File.Exists(path)) File.Replace(temp, path, null);
                else File.Move(temp, path);
                return new { file = Path.GetFileName(path) };
            } catch (Exception ex) {
                throw new IOException("导出失败，请确认 PDF 未被占用，且保存位置可写。" + ex.Message, ex);
            } finally {
                try { if (File.Exists(temp)) File.Delete(temp); } catch (IOException) {}
            }
        }
    }
}
