// D&D Стол — настольный лаунчер сервера.
//
// Двойной клик по DND-Stol-Server.exe:
//   1. находит Node.js;
//   2. если сервер ещё не слушает порт — запускает `node server/index.mjs`
//      в этом же окне консоли (все логи видны, Ctrl+C останавливает сервер);
//   3. ждёт, пока порт откроется, и открывает игру в браузере по умолчанию.
//
// Если сервер уже запущен, второй экземпляр не поднимается: лаунчер просто
// открывает браузер и сообщает, что сервер работает.
//
// Ключи: --port <номер>, --no-browser, --help.
// Переменные окружения: PORT, DND_NO_BROWSER=1.

using System;
using System.Diagnostics;
using System.Globalization;
using System.IO;
using System.Net.Sockets;
using System.Text;
using System.Threading;

[assembly: System.Reflection.AssemblyTitle("D&D Стол — сервер")]
[assembly: System.Reflection.AssemblyDescription("Запускает локальный сервер D&D Стол и открывает игру в браузере")]
[assembly: System.Reflection.AssemblyProduct("D&D Стол")]
[assembly: System.Reflection.AssemblyCompany("D&D Стол")]
[assembly: System.Reflection.AssemblyVersion("1.1.0.0")]
[assembly: System.Reflection.AssemblyFileVersion("1.1.0.0")]

namespace DndTable
{
    internal static class Launcher
    {
        private const int DefaultPort = 3000;
        private static readonly string AppDir = AppDomain.CurrentDomain.BaseDirectory;
        private static int _port = DefaultPort;
        private static bool _openBrowser = true;

        private static int Main(string[] args)
        {
            try { Console.Title = "D&D Стол — сервер"; } catch { }
            try { Console.OutputEncoding = Encoding.UTF8; } catch { }

            if (!ParseArgs(args)) return 0;

            string serverEntry = Path.Combine(Path.Combine(AppDir, "server"), "index.mjs");
            if (!File.Exists(serverEntry))
            {
                return Fail("Рядом с этим файлом нет папки server. Запускайте DND-Stol-Server.exe " +
                            "из папки проекта (там, где лежат server, web и data).");
            }

            string url = "http://localhost:" + _port.ToString(CultureInfo.InvariantCulture);

            // Сервер уже работает — второй экземпляр не нужен.
            if (IsPortOpen(_port))
            {
                WriteLine("Сервер уже запущен на порту " + _port + ".", ConsoleColor.Green);
                WriteLine("Адрес: " + url);
                if (_openBrowser) OpenBrowser(url);
                WriteLine("");
                WaitEnter("Нажмите Enter, чтобы закрыть окно");
                return 0;
            }

            string node = FindNode();
            if (node == null)
            {
                return Fail("Node.js не найден. Установите Node.js 22.5 или новее с https://nodejs.org/ " +
                            "и запустите файл снова.");
            }

            WriteLine("Запускаю сервер D&D Стол…", ConsoleColor.Cyan);
            WriteLine("Игра откроется в браузере автоматически. Остановить сервер — Ctrl+C или закрыть окно.");
            WriteLine("");

            ProcessStartInfo info = new ProcessStartInfo();
            info.FileName = node;
            info.Arguments = "\"" + serverEntry + "\"";
            info.WorkingDirectory = AppDir;
            info.UseShellExecute = false;
            info.CreateNoWindow = false;
            info.EnvironmentVariables["PORT"] = _port.ToString(CultureInfo.InvariantCulture);
            // База живёт в пользовательском каталоге, а не рядом с программой:
            // переустановка приложения не должна стирать аккаунты и столы.
            string userData = Path.Combine(
                Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),
                "OurTable",
                "data");
            info.EnvironmentVariables["DND_DATA_DIR"] = userData;

            Process server;
            try
            {
                server = Process.Start(info);
            }
            catch (Exception error)
            {
                return Fail("Не удалось запустить Node.js: " + error.Message);
            }
            if (server == null)
            {
                return Fail("Не удалось запустить Node.js.");
            }

            if (_openBrowser)
            {
                Thread opener = new Thread(delegate() { OpenWhenReady(url, server); });
                opener.IsBackground = true;
                opener.Start();
            }

            server.WaitForExit();
            int code = server.ExitCode;

            WriteLine("");
            if (code == 0)
            {
                WriteLine("Сервер остановлен.", ConsoleColor.Green);
            }
            else
            {
                WriteLine("Сервер завершился с кодом " + code + ". Проверьте сообщения выше.", ConsoleColor.Yellow);
            }
            WaitEnter("Нажмите Enter, чтобы закрыть окно");
            return code;
        }

        /// <summary>Читает --port/--no-browser/--help. Возвращает false, если запуск не нужен.</summary>
        private static bool ParseArgs(string[] args)
        {
            for (int i = 0; i < args.Length; i++)
            {
                string arg = (args[i] ?? "").Trim().ToLowerInvariant();
                if (arg == "--help" || arg == "-h" || arg == "/?")
                {
                    WriteLine("D&D Стол — сервер", ConsoleColor.Cyan);
                    WriteLine("");
                    WriteLine("  DND-Stol-Server.exe [--port 8080] [--no-browser]");
                    WriteLine("");
                    WriteLine("  --port <номер>  порт сервера (по умолчанию 3000 или переменная PORT)");
                    WriteLine("  --no-browser    не открывать браузер автоматически");
                    WriteLine("  --help          эта справка");
                    return false;
                }
                if (arg == "--no-browser" || arg == "-nobrowser") _openBrowser = false;
                if (arg == "--port" || arg == "-p")
                {
                    int parsed;
                    if (i + 1 < args.Length && int.TryParse(args[i + 1], NumberStyles.Integer, CultureInfo.InvariantCulture, out parsed) && parsed > 0 && parsed < 65536)
                    {
                        _port = parsed;
                        i++;
                    }
                    else
                    {
                        Fail("Некорректный порт. Пример: --port 8080");
                        return false;
                    }
                }
            }

            string envPort = Environment.GetEnvironmentVariable("PORT");
            int envParsed;
            if (_port == DefaultPort && !string.IsNullOrEmpty(envPort) &&
                int.TryParse(envPort, NumberStyles.Integer, CultureInfo.InvariantCulture, out envParsed) &&
                envParsed > 0 && envParsed < 65536)
            {
                _port = envParsed;
            }
            if (Environment.GetEnvironmentVariable("DND_NO_BROWSER") == "1") _openBrowser = false;
            return true;
        }

        /// <summary>Ищет node.exe рядом с лаунчером, затем в PATH и папках установки.</summary>
        private static string FindNode()
        {
            // Портативная сборка из установщика кладёт node.exe рядом — берём его.
            string bundled = Path.Combine(AppDir, "node.exe");
            if (File.Exists(bundled)) return bundled;

            string path = Environment.GetEnvironmentVariable("PATH") ?? "";
            foreach (string raw in path.Split(';'))
            {
                string dir = raw.Trim().Trim('"');
                if (dir.Length == 0) continue;
                try
                {
                    string candidate = Path.Combine(dir, "node.exe");
                    if (File.Exists(candidate)) return candidate;
                }
                catch
                {
                    // Некорректная запись в PATH — пропускаем.
                }
            }

            string[] common = new string[]
            {
                Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.ProgramFiles), "nodejs\\node.exe"),
                Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.ProgramFilesX86), "nodejs\\node.exe"),
                Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "Programs\\nodejs\\node.exe"),
            };
            foreach (string candidate in common)
            {
                try
                {
                    if (File.Exists(candidate)) return candidate;
                }
                catch { }
            }
            return null;
        }

        /// <summary>Ждёт открытия порта и открывает браузер; при падении сервера молчит.</summary>
        private static void OpenWhenReady(string url, Process server)
        {
            for (int attempt = 0; attempt < 120; attempt++)
            {
                if (server.HasExited) return;
                if (IsPortOpen(_port))
                {
                    // Небольшая пауза, чтобы сервер успел отдать первый ответ.
                    Thread.Sleep(150);
                    OpenBrowser(url);
                    return;
                }
                Thread.Sleep(250);
            }
        }

        private static void OpenBrowser(string url)
        {
            try
            {
                ProcessStartInfo info = new ProcessStartInfo();
                info.FileName = url;
                info.UseShellExecute = true;
                Process.Start(info);
                WriteLine("Браузер: " + url, ConsoleColor.Green);
            }
            catch (Exception error)
            {
                WriteLine("Не удалось открыть браузер: " + error.Message, ConsoleColor.Yellow);
                WriteLine("Откройте вручную: " + url);
            }
        }

        /// <summary>Проверяет, слушает ли кто-то порт на localhost.</summary>
        private static bool IsPortOpen(int port)
        {
            return CanConnect("127.0.0.1", port);
        }

        private static bool CanConnect(string host, int port)
        {
            TcpClient client = new TcpClient();
            try
            {
                IAsyncResult pending = client.BeginConnect(host, port, null, null);
                if (!pending.AsyncWaitHandle.WaitOne(250)) return false;
                client.EndConnect(pending);
                return true;
            }
            catch
            {
                return false;
            }
            finally
            {
                try { client.Close(); } catch { }
            }
        }

        private static void WaitEnter(string prompt)
        {
            try
            {
                Console.WriteLine(prompt);
                Console.ReadLine();
            }
            catch { }
        }

        private static int Fail(string message)
        {
            WriteLine("");
            WriteLine(message, ConsoleColor.Yellow);
            WaitEnter("Нажмите Enter, чтобы закрыть окно");
            return 1;
        }

        private static void WriteLine(string text)
        {
            WriteLine(text, Console.ForegroundColor);
        }

        private static void WriteLine(string text, ConsoleColor color)
        {
            try
            {
                Console.ForegroundColor = color;
                Console.WriteLine(text);
                Console.ResetColor();
            }
            catch
            {
                Console.WriteLine(text);
            }
        }
    }
}
