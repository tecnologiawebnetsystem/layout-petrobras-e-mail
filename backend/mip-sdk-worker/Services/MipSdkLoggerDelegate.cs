using Microsoft.InformationProtection;
using MipLogLevel = Microsoft.InformationProtection.LogLevel;
using NetLogLevel = Microsoft.Extensions.Logging.LogLevel;

namespace MipSdkWorker.Services;

/// <summary>Encaminha os logs nativos do MIP SDK para o ILogger (diagnóstico temporário).</summary>
public sealed class MipSdkLoggerDelegate : ILoggerDelegateV3
{
    private readonly ILogger _logger;

    public MipSdkLoggerDelegate(ILogger logger)
    {
        _logger = logger;
    }

    public void Init(string storagePath)
    {
    }

    public void Flush()
    {
    }

    public void WriteToLog(LogMessageData data) =>
        Write(data.LogLevel, data.Message, data.FunctionName, data.FileName, data.LineNumber);

    public void WriteToLog(MipLogLevel logLevel, string message, string functionName, string fileName, int lineNo) =>
        Write(logLevel, message, functionName, fileName, lineNo);

    private void Write(MipLogLevel logLevel, string message, string functionName, string fileName, int lineNo)
    {
        try
        {
            var level = logLevel switch
            {
                MipLogLevel.Error => NetLogLevel.Error,
                MipLogLevel.Warning => NetLogLevel.Warning,
                MipLogLevel.Info => NetLogLevel.Information,
                _ => NetLogLevel.Debug,
            };

            _logger.Log(level, "MIPSDK {Function} ({File}:{Line}): {Message}", functionName, fileName, lineNo, message);
        }
        catch
        {
            // Falha de log do SDK nunca deve interromper o processamento do arquivo.
        }
    }
}
