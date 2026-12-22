// Our Table — установщик одним файлом.
//
// Внутри этого exe лежит zip с приложением: node.exe, сервер, собранный клиент
// и зависимости. Установщик распаковывает его в папку пользователя, создаёт
// ярлыки и запись «Удаление программ».
//
//   OurTable-Setup.exe            обычная установка, в конце предлагает запуск
//   OurTable-Setup.exe /S         тихая установка без вопросов и запуска
//   OurTable-Setup.exe /D=путь    установить в свою папку
//   OurTable-Setup.exe /uninstall удалить установленное приложение
//
// Формат контейнера: [этот exe][zip][8 байт длины zip][8 байт смещения]["OURTBLOB"]

using System;
using System.Diagnostics;
using System.Globalization;
using System.IO;
using System.IO.Compression;
using System.Reflection;
using System.Text;
using System.Windows.Forms;
using Microsoft.Win32;

[assembly: AssemblyTitle("Our Table — установщик")]
[assembly: AssemblyProduct("Our Table")]
[assembly: AssemblyVersion("1.0.0.0")]

internal static class Setup
{
    private const string FooterMagic = "OURTBLOB";
    private const string AppName = "Our Table";
    private const string AppVersion = "1.0";
    private const string UninstallKey = @"Software\Microsoft\Windows\CurrentVersion\Uninstall\OurTable";

    private static readonly string DefaultDir = Path.Combine(
        Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),
        "Programs",
        "OurTable");

    private static int Main(string[] args)
    {
        bool silent = false;
        bool uninstall = false;
        string target = DefaultDir;

        foreach (string arg in args)
        {
            string value = arg.Trim();
            if (value.Equals("/S", StringComparison.OrdinalIgnoreCase)) silent = true;
            else if (value.Equals("/uninstall", StringComparison.OrdinalIgnoreCase)) uninstall = true;
            else if (value.StartsWith("/D=", StringComparison.OrdinalIgnoreCase))
            {
                target = value.Substring(3).Trim('"');
            }
        }

        try
        {
            if (uninstall)
            {
                return Remove(silent);
            }
            return Install(target, silent);
        }
        catch (Exception error)
        {
            // Тихая установка всё равно должна оставить след: пишем лог рядом с TEMP.
            try
            {
                File.WriteAllText(
                    Path.Combine(Path.GetTempPath(), "OurTable-setup.log"),
                    DateTime.Now.ToString("u") + Environment.NewLine + error);
            }
            catch
            {
                // лог не критичен
            }
            if (!silent)
            {
                MessageBox.Show(error.Message, AppName, MessageBoxButtons.OK, MessageBoxIcon.Error);
            }
            else
            {
                Console.Error.WriteLine(error.Message);
            }
            return 1;
        }
    }

    private static int Install(string target, bool silent)
    {
        byte[] zip = ReadPayload();
        if (zip == null)
        {
            throw new InvalidOperationException("Установочный файл повреждён: внутри нет данных приложения.");
        }

        if (!silent)
        {
            Console.WriteLine("Устанавливаю {0} в {1}", AppName, target);
        }
        Directory.CreateDirectory(target);

        using (var archive = new ZipArchive(new MemoryStream(zip), ZipArchiveMode.Read))
        {
            foreach (ZipArchiveEntry entry in archive.Entries)
            {
                string path = Path.Combine(target, entry.FullName.Replace('/', '\\'));
                // Каталоги в архиве: имя пустое или заканчивается слэшем.
                if (string.IsNullOrEmpty(entry.Name) || entry.FullName.EndsWith("/", StringComparison.Ordinal))
                {
                    Directory.CreateDirectory(path.TrimEnd('\\'));
                    continue;
                }
                string folder = Path.GetDirectoryName(path);
                if (!string.IsNullOrEmpty(folder)) Directory.CreateDirectory(folder);
                entry.ExtractToFile(path, true);
            }
        }

        CreateShortcut(Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.DesktopDirectory), AppName + ".lnk"), target);
        CreateShortcut(Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.Programs), AppName + ".lnk"), target);
        RegisterUninstall(target);

        if (!silent)
        {
            Console.WriteLine("Готово.");
            DialogResult answer = MessageBox.Show(
                "Приложение установлено.\n\nЗапустить сервер сейчас?",
                AppName,
                MessageBoxButtons.YesNo,
                MessageBoxIcon.Question);
            if (answer == DialogResult.Yes)
            {
                Process.Start(new ProcessStartInfo(Path.Combine(target, "OurTable-Server.exe"))
                {
                    WorkingDirectory = target,
                    UseShellExecute = true,
                });
            }
        }
        return 0;
    }

    private static int Remove(bool silent)
    {
        if (!silent &&
            MessageBox.Show("Удалить " + AppName + " вместе с данными столов?", AppName,
                MessageBoxButtons.YesNo, MessageBoxIcon.Warning) != DialogResult.Yes)
        {
            return 0;
        }

        string dir = ReadInstallLocation() ?? DefaultDir;
        DeleteShortcut(Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.DesktopDirectory), AppName + ".lnk"));
        DeleteShortcut(Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.Programs), AppName + ".lnk"));
        try
        {
            Registry.CurrentUser.DeleteSubKeyTree(UninstallKey, false);
        }
        catch
        {
            // ключа уже нет
        }

        // Себя удалить нельзя, пока процесс жив: отдаём папку cmd.
        var start = new ProcessStartInfo("cmd.exe")
        {
            Arguments = "/c timeout /t 2 >nul & rmdir /s /q \"" + dir + "\"",
            CreateNoWindow = true,
            UseShellExecute = false,
        };
        Process.Start(start);
        if (!silent) Console.WriteLine("Удаляю " + dir + "…");
        return 0;
    }

    private static void RegisterUninstall(string target)
    {
        using (RegistryKey key = Registry.CurrentUser.CreateSubKey(UninstallKey))
        {
            key.SetValue("DisplayName", AppName);
            key.SetValue("DisplayVersion", AppVersion);
            key.SetValue("InstallLocation", target);
            key.SetValue("DisplayIcon", Path.Combine(target, "OurTable-Server.exe"));
            key.SetValue("UninstallString", "\"" + Application.ExecutablePath + "\" /uninstall");
            key.SetValue("NoModify", 1, RegistryValueKind.DWord);
            key.SetValue("NoRepair", 1, RegistryValueKind.DWord);
        }
    }

    private static string ReadInstallLocation()
    {
        using (RegistryKey key = Registry.CurrentUser.OpenSubKey(UninstallKey))
        {
            return key == null ? null : key.GetValue("InstallLocation") as string;
        }
    }

    private static void CreateShortcut(string path, string target)
    {
        try
        {
            Type shellType = Type.GetTypeFromProgID("WScript.Shell");
            if (shellType == null) return;
            object shell = Activator.CreateInstance(shellType);
            object shortcut = shellType.InvokeMember("CreateShortcut", BindingFlags.InvokeMethod, null, shell,
                new object[] { path });
            Type shortcutType = shortcut.GetType();
            shortcutType.InvokeMember("TargetPath", BindingFlags.SetProperty, null, shortcut,
                new object[] { Path.Combine(target, "OurTable-Server.exe") });
            shortcutType.InvokeMember("WorkingDirectory", BindingFlags.SetProperty, null, shortcut,
                new object[] { target });
            shortcutType.InvokeMember("Description", BindingFlags.SetProperty, null, shortcut,
                new object[] { "Запустить сервер Our Table и открыть игру в браузере" });
            shortcutType.InvokeMember("IconLocation", BindingFlags.SetProperty, null, shortcut,
                new object[] { Path.Combine(target, "our-table.ico") });
            shortcutType.InvokeMember("Save", BindingFlags.InvokeMethod, null, shortcut, null);
        }
        catch
        {
            // ярлык — приятный бонус, без него установка не падает
        }
    }

    private static void DeleteShortcut(string path)
    {
        try
        {
            if (File.Exists(path)) File.Delete(path);
        }
        catch
        {
            // занят — не страшно
        }
    }

    /// <summary>Достаёт zip, приклеенный в конец этого exe.</summary>
    private static byte[] ReadPayload()
    {
        using (var stream = new FileStream(Application.ExecutablePath, FileMode.Open, FileAccess.Read, FileShare.Read))
        {
            if (stream.Length < 24) return null;
            var footer = new byte[24];
            stream.Seek(-24, SeekOrigin.End);
            stream.Read(footer, 0, footer.Length);
            string magic = Encoding.ASCII.GetString(footer, 16, 8);
            if (magic != FooterMagic) return null;

            long length = BitConverter.ToInt64(footer, 0);
            long offset = BitConverter.ToInt64(footer, 8);
            if (length <= 0 || offset <= 0 || offset + length > stream.Length - 24) return null;

            var data = new byte[length];
            stream.Seek(offset, SeekOrigin.Begin);
            int read = 0;
            while (read < length)
            {
                int chunk = stream.Read(data, read, (int)length - read);
                if (chunk <= 0) break;
                read += chunk;
            }
            return data;
        }
    }
}
