using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.DependencyInjection;
using NexusMDWeb.Tests.Infrastructure;
using Xunit;

namespace NexusMDWeb.Tests;

public class TestFactoryTests
{
    // Every reload-on-change file source holds an inotify instance for the host's lifetime. The suite runs
    // hundreds of hosts, and Linux allows 128 instances per user (the default, and GitHub's ubuntu-26.04).
    [Fact]
    public void A_test_host_watches_no_config_files()
    {
        using var f = new TestFactory();
        var config = (IConfigurationRoot)f.Services.GetRequiredService<IConfiguration>();

        var watched = config.Providers.OfType<FileConfigurationProvider>()
            .Where(p => p.Source.ReloadOnChange)
            .Select(p => p.Source.Path);

        Assert.Empty(watched);
    }
}
