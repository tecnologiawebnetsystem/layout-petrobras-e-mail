using System.ComponentModel;
using System.Diagnostics;
using System.Net;
using System.Net.Security;
using System.Net.Sockets;
using System.Security.Cryptography.X509Certificates;
using Microsoft.Extensions.Options;
using MipSdkWorker.Options;

namespace MipSdkWorker.Services;

/// <summary>
/// Registra nos logs (prefixo NETDIAG) o resultado de DNS, TCP, TLS e curl para os destinos do MIP.
/// Hosts e comandos são fixos; nenhum valor externo é usado em processos ou conexões.
/// </summary>
public sealed class NetworkDiagnosticsService
{
    private static readonly (string Host, string Path)[] Targets =
    [
        ("api.aadrm.com", "/my/v2/enduserlicenses"),
        ("login.microsoftonline.com", "/"),
        ("login.windows.net", "/"),
        ("syncservice.o365syncservice.com", "/"),
    ];

    private static readonly string[] ProxyVariables =
        ["HTTPS_PROXY", "https_proxy", "HTTP_PROXY", "http_proxy", "ALL_PROXY", "all_proxy", "NO_PROXY", "no_proxy"];

    private const string CurlFormat =
        "HTTP=%{http_code} IP=%{remote_ip} DNS=%{time_namelookup}s TCP=%{time_connect}s TLS=%{time_appconnect}s Total=%{time_total}s";

    private const int MaxOutputLength = 400;
    private static readonly TimeSpan MinInterval = TimeSpan.FromMinutes(10);
    private static readonly TimeSpan StepTimeout = TimeSpan.FromSeconds(5);

    private readonly ILogger<NetworkDiagnosticsService> _logger;
    private readonly MipWorkerOptions _options;
    private readonly SemaphoreSlim _gate = new(1, 1);
    private DateTime _lastRunUtc = DateTime.MinValue;

    public NetworkDiagnosticsService(
        ILogger<NetworkDiagnosticsService> logger,
        IOptions<MipWorkerOptions> options)
    {
        _logger = logger;
        _options = options.Value;
    }

    /// <summary>Nunca lança exceção; execuções automáticas respeitam um intervalo mínimo.</summary>
    public async Task RunAsync(string trigger, bool force = false, CancellationToken ct = default)
    {
        if (!_options.NetworkDiagnosticsEnabled) return;
        if (!await _gate.WaitAsync(0, CancellationToken.None)) return;

        try
        {
            var now = DateTime.UtcNow;
            if (!force && now - _lastRunUtc < MinInterval) return;
            _lastRunUtc = now;

            _logger.LogInformation(
                "NETDIAG[{Trigger}] Início. OSSupportsIPv6={OsIpv6}; DOTNET_SYSTEM_NET_DISABLEIPV6={DisableIpv6}; Proxy={Proxy}",
                trigger,
                Socket.OSSupportsIPv6,
                Environment.GetEnvironmentVariable("DOTNET_SYSTEM_NET_DISABLEIPV6") ?? "não definido",
                DescribeProxy());

            await Task.WhenAll(Targets.Select(t => CheckTargetAsync(trigger, t.Host, t.Path, ct)));

            _logger.LogInformation("NETDIAG[{Trigger}] Concluído.", trigger);
        }
        catch (Exception ex)
        {
            _logger.LogWarning(ex, "NETDIAG[{Trigger}] Diagnóstico interrompido.", trigger);
        }
        finally
        {
            _gate.Release();
        }
    }

    private async Task CheckTargetAsync(string trigger, string host, string path, CancellationToken ct)
    {
        try
        {
            await CheckManagedAsync(trigger, host, ct);
            await CheckCurlAsync(trigger, host, path, ct);
        }
        catch (Exception ex)
        {
            _logger.LogWarning(ex, "NETDIAG[{Trigger}] {Host} verificação interrompida.", trigger, host);
        }
    }

    // DNS, TCP e TLS pelo runtime .NET.
    private async Task CheckManagedAsync(string trigger, string host, CancellationToken ct)
    {
        var dnsTimer = Stopwatch.StartNew();
        IPAddress[] addresses;
        try
        {
            using var cts = Linked(ct, StepTimeout);
            addresses = await Dns.GetHostAddressesAsync(host, cts.Token);
        }
        catch (Exception ex)
        {
            _logger.LogWarning(
                "NETDIAG[{Trigger}] {Host} DNS .NET falhou após {ElapsedMs} ms: {Error}",
                trigger, host, dnsTimer.ElapsedMilliseconds, Describe(ex));
            return;
        }

        _logger.LogInformation(
            "NETDIAG[{Trigger}] {Host} DNS .NET ({ElapsedMs} ms): {Addresses}",
            trigger, host, dnsTimer.ElapsedMilliseconds,
            string.Join(", ", addresses.Select(a => $"{a} ({Family(a)})")));

        var tlsChecked = false;
        foreach (var address in addresses)
        {
            var tcpTimer = Stopwatch.StartNew();
            try
            {
                using var socket = new Socket(address.AddressFamily, SocketType.Stream, ProtocolType.Tcp);
                using (var cts = Linked(ct, StepTimeout))
                {
                    await socket.ConnectAsync(new IPEndPoint(address, 443), cts.Token);
                }

                _logger.LogInformation(
                    "NETDIAG[{Trigger}] {Host} TCP 443 {Address} ({Family}) conectou em {ElapsedMs} ms.",
                    trigger, host, address, Family(address), tcpTimer.ElapsedMilliseconds);

                if (!tlsChecked)
                {
                    tlsChecked = true;
                    await CheckTlsAsync(trigger, host, socket, ct);
                }
            }
            catch (Exception ex)
            {
                _logger.LogWarning(
                    "NETDIAG[{Trigger}] {Host} TCP 443 {Address} ({Family}) falhou após {ElapsedMs} ms: {Error}",
                    trigger, host, address, Family(address), tcpTimer.ElapsedMilliseconds, Describe(ex));
            }
        }
    }

    private async Task CheckTlsAsync(string trigger, string host, Socket socket, CancellationToken ct)
    {
        var timer = Stopwatch.StartNew();
        try
        {
            using var cts = Linked(ct, StepTimeout);
            using var stream = new NetworkStream(socket, ownsSocket: false);
            using var ssl = new SslStream(stream);
            await ssl.AuthenticateAsClientAsync(new SslClientAuthenticationOptions { TargetHost = host }, cts.Token);

            using var certificate = ssl.RemoteCertificate is null ? null : new X509Certificate2(ssl.RemoteCertificate);
            _logger.LogInformation(
                "NETDIAG[{Trigger}] {Host} TLS ok em {ElapsedMs} ms: protocolo={Protocol}; emissor={Issuer}",
                trigger, host, timer.ElapsedMilliseconds, ssl.SslProtocol, certificate?.Issuer ?? "desconhecido");
        }
        catch (Exception ex)
        {
            _logger.LogWarning(
                "NETDIAG[{Trigger}] {Host} TLS falhou após {ElapsedMs} ms: {Error}",
                trigger, host, timer.ElapsedMilliseconds, Describe(ex));
        }
    }

    // curl usa a pilha nativa (glibc/libcurl), a mais próxima do SDK MIP, que ignora DOTNET_SYSTEM_NET_DISABLEIPV6.
    private async Task CheckCurlAsync(string trigger, string host, string path, CancellationToken ct)
    {
        var url = $"https://{host}{path}";
        var modes = new (string Label, string? Flag)[] { ("padrão", null), ("IPv4", "-4"), ("IPv6", "-6") };

        await Task.WhenAll(modes.Select(async mode =>
        {
            var arguments = new List<string> { "-sS", "--connect-timeout", "5", "--max-time", "15" };
            if (mode.Flag is not null) arguments.Add(mode.Flag);
            arguments.AddRange(["-o", OperatingSystem.IsWindows() ? "NUL" : "/dev/null", "-w", CurlFormat, url]);

            var result = await RunProcessAsync("curl", arguments, TimeSpan.FromSeconds(20), ct);
            _logger.LogInformation("NETDIAG[{Trigger}] {Host} curl {Mode}: {Result}", trigger, host, mode.Label, result);
        }));
    }

    private static async Task<string> RunProcessAsync(
        string fileName, IEnumerable<string> arguments, TimeSpan timeout, CancellationToken ct)
    {
        var startInfo = new ProcessStartInfo(fileName)
        {
            RedirectStandardOutput = true,
            RedirectStandardError = true,
            UseShellExecute = false,
            CreateNoWindow = true,
        };
        foreach (var argument in arguments) startInfo.ArgumentList.Add(argument);

        using var process = new Process { StartInfo = startInfo };
        try
        {
            process.Start();
        }
        catch (Win32Exception)
        {
            return $"{fileName} indisponível no container";
        }

        using var cts = Linked(ct, timeout);
        try
        {
            var stdout = process.StandardOutput.ReadToEndAsync(cts.Token);
            var stderr = process.StandardError.ReadToEndAsync(cts.Token);
            await process.WaitForExitAsync(cts.Token);
            return $"exit={process.ExitCode}; saída={Compact(await stdout)}; erro={Compact(await stderr)}";
        }
        catch (OperationCanceledException)
        {
            try { process.Kill(entireProcessTree: true); } catch (InvalidOperationException) { }
            return $"timeout após {timeout.TotalSeconds:0} s";
        }
    }

    private static CancellationTokenSource Linked(CancellationToken ct, TimeSpan timeout)
    {
        var cts = CancellationTokenSource.CreateLinkedTokenSource(ct);
        cts.CancelAfter(timeout);
        return cts;
    }

    private static string Family(IPAddress address) =>
        address.AddressFamily == AddressFamily.InterNetworkV6 ? "IPv6" : "IPv4";

    private static string Describe(Exception ex) =>
        ex is OperationCanceledException ? "timeout" : $"{ex.GetType().Name}: {ex.Message}";

    private static string Compact(string? text)
    {
        var single = string.Join(' ',
            (text ?? string.Empty).Split(new[] { '\r', '\n' }, StringSplitOptions.RemoveEmptyEntries | StringSplitOptions.TrimEntries));
        return single.Length <= MaxOutputLength ? single : single[..MaxOutputLength] + "…";
    }

    // Registra apenas esquema, host e porta para não expor credenciais embutidas na URL do proxy.
    private static string DescribeProxy()
    {
        var entries = ProxyVariables
            .Select(name => (Name: name, Value: Environment.GetEnvironmentVariable(name)))
            .Where(e => !string.IsNullOrWhiteSpace(e.Value))
            .Select(e => $"{e.Name}={SanitizeProxy(e.Name, e.Value!)}")
            .ToArray();

        return entries.Length == 0 ? "nenhum" : string.Join(", ", entries);
    }

    private static string SanitizeProxy(string name, string value)
    {
        if (name.Equals("no_proxy", StringComparison.OrdinalIgnoreCase))
        {
            return Compact(value);
        }

        return Uri.TryCreate(value, UriKind.Absolute, out var uri) && uri.Host.Length > 0
            ? $"{uri.Scheme}://{uri.Host}:{uri.Port}"
            : "definido";
    }
}

public sealed class NetworkDiagnosticsHostedService : BackgroundService
{
    private readonly NetworkDiagnosticsService _diagnostics;

    public NetworkDiagnosticsHostedService(NetworkDiagnosticsService diagnostics)
    {
        _diagnostics = diagnostics;
    }

    protected override async Task ExecuteAsync(CancellationToken stoppingToken)
    {
        try
        {
            await Task.Delay(TimeSpan.FromSeconds(5), stoppingToken);
            await _diagnostics.RunAsync("startup", force: true, stoppingToken);
        }
        catch (OperationCanceledException)
        {
        }
    }
}
