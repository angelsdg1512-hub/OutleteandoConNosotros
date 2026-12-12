using Microsoft.Extensions.FileProviders;

// Servidor liviano opcional solo para vista previa local desde Visual Studio o CLI.
// En producción la PWA corre de forma 100% independiente en GitHub Pages / Netlify + Firebase sin encender la PC.
var builder = WebApplication.CreateBuilder(args);
var app = builder.Build();

var rootPath = File.Exists(Path.Combine(app.Environment.ContentRootPath, "index.html"))
    ? app.Environment.ContentRootPath
    : Path.GetFullPath(Path.Combine(app.Environment.ContentRootPath, ".."));

var fileProvider = new PhysicalFileProvider(rootPath);

app.UseDefaultFiles(new DefaultFilesOptions
{
    FileProvider = fileProvider
});

app.UseStaticFiles(new StaticFileOptions
{
    FileProvider = fileProvider,
    ServeUnknownFileTypes = false
});

app.Run();
