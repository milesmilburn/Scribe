using System.Text.Json;

/*
    Loads reference game data (weapons, classes, items, etc.) from the JSON files in
    bundles/Core at startup. Each subfolder under bundles/Core becomes a category keyed
    by the folder name; every *.json file inside is parsed as a raw JsonElement so we
    can serve it back to the client without defining a C# shape per content type.
*/
public class BundleService
{
    private readonly IReadOnlyDictionary<string, IReadOnlyList<JsonElement>> _byCategory;

    public BundleService()
    {
        var dict = new Dictionary<string, IReadOnlyList<JsonElement>>(StringComparer.OrdinalIgnoreCase);
        var bundleRoot = Path.Combine(AppContext.BaseDirectory, "bundles", "Core");

        if (!Directory.Exists(bundleRoot))
        {
            _byCategory = dict;
            return;
        }

        foreach (var categoryDir in Directory.EnumerateDirectories(bundleRoot))
        {
            var category = Path.GetFileName(categoryDir);
            var entries = new List<JsonElement>();

            foreach (var file in Directory.EnumerateFiles(categoryDir, "*.json", SearchOption.TopDirectoryOnly))
            {
                var json = File.ReadAllText(file);
                var doc = JsonDocument.Parse(json);
                entries.Add(doc.RootElement.Clone()); // Clone so we can dispose the document.
                doc.Dispose();
            }

            dict[category] = entries;
        }

        _byCategory = dict;
    }

    public IReadOnlyList<JsonElement>? GetAll(string category)
    {
        return _byCategory.TryGetValue(category, out var entries) ? entries : null;
    }

    public JsonElement? GetById(string category, string id)
    {
        var entries = GetAll(category);
        if (entries is null) return null;

        foreach (var entry in entries)
        {
            if (entry.TryGetProperty("id", out var idProp)
                && idProp.ValueKind == JsonValueKind.String
                && string.Equals(idProp.GetString(), id, StringComparison.OrdinalIgnoreCase))
            {
                return entry;
            }
        }

        return null;
    }
}
