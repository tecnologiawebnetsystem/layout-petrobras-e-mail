using System.Net;
using System.Net.Sockets;
using Microsoft.Identity.Client;

namespace MipSdkWorker.Services.Auth;

/// <summary>
/// Factory de HttpClient para MSAL que força apenas IPv4 via ConnectCallback.
///
/// Problema resolvido: em ambientes AWS/RIC sem rota IPv6, a tentativa de conexao
/// AAAA para login.microsoftonline.com trava por ~240-360 s (RFC 6555 Happy Eyeballs).
/// O ConnectCallback filtra explicitamente apenas enderecos IPv4 (AddressFamily.InterNetwork).
///
/// Acoplado a DOTNET_SYSTEM_NET_DISABLEIPV6=1 no Dockerfile como defesa adicional.
/// </summary>
internal sealed class MsalHttpClientFactory : IMsalHttpClientFactory
{
    private static readonly HttpClient _msalHttpClient = new(new SocketsHttpHandler
    {
        ConnectCallback = ConnectIpv4Async,
        PooledConnectionLifetime = TimeSpan.FromMinutes(5)
    });

    public HttpClient GetHttpClient() => _msalHttpClient;

    private static async ValueTask<Stream> ConnectIpv4Async(
        SocketsHttpConnectionContext context,
        CancellationToken cancellationToken)
    {
        IPAddress[] addresses = await Dns.GetHostAddressesAsync(
            context.DnsEndPoint.Host, cancellationToken);

        SocketException? lastError = null;

        foreach (IPAddress address in addresses.Where(
            a => a.AddressFamily == AddressFamily.InterNetwork))
        {
            Socket socket = new(AddressFamily.InterNetwork, SocketType.Stream, ProtocolType.Tcp);

            try
            {
                await socket.ConnectAsync(
                    new IPEndPoint(address, context.DnsEndPoint.Port), cancellationToken);
                return new NetworkStream(socket, ownsSocket: true);
            }
            catch (SocketException exception)
            {
                socket.Dispose();
                lastError = exception;
            }
            catch
            {
                socket.Dispose();
                throw;
            }
        }

        throw lastError ?? new SocketException((int)SocketError.HostNotFound);
    }
}