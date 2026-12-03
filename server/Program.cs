using Microsoft.AspNetCore.SignalR;
using Microsoft.EntityFrameworkCore;

var builder = WebApplication.CreateBuilder(args);

builder.Services.AddDbContext<ScribeDbContext>();
builder.Services.AddSignalR();

// Setup CORS (Allows the dev frontend to interact with the server because they exist on different ports, i.e., different origins.)
builder.Services.AddCors(options =>
{
    options.AddPolicy(name: "ClientDev",
                      policy  =>
                      {
                          policy.WithOrigins("http://localhost:5173")
                            .AllowAnyHeader()
                            .AllowAnyMethod()
                            .AllowCredentials();
                      });
});

builder.Services.AddSingleton<PresenceTracker>();
builder.Services.AddSingleton<BundleService>();

var app = builder.Build();
app.UseCors("ClientDev");
app.MapHub<SessionHub>("/hubs/session");
app.UseHttpsRedirection();

#region SessionEndpoints

app.MapPost("/api/sessions", async (ScribeDbContext db) =>
{
    Session session = new Session
    {
        JoinCode = GenerateJoinCode(),
        GameMasterId = 0,
        GmToken = Guid.NewGuid().ToString("N"), // Using N formats the GUID without hyphens
        IsActive = true,
        CreatedAt = DateTime.UtcNow
    };

    db.Sessions.Add(session);
    await db.SaveChangesAsync();

    return Results.Created($"/api/sessions/{session.JoinCode}", new {session.GmToken, session.JoinCode});
});

app.MapGet("/api/sessions/{code}", async (string code, ScribeDbContext db) =>
{
    var session = await db.Sessions.FirstOrDefaultAsync(s => s.JoinCode == code);

    if (session is null)
        return Results.NotFound(new { error = "Session not found."});
    
    if (!session.IsActive)
        return Results.Conflict(new {error = "Session is not active."});

    SessionResponse response = new(session.JoinCode, session.IsActive);
    return Results.Ok(response);
});

app.MapPost("/api/sessions/{code}/join", async (string code, ScribeDbContext db) =>
{
    var session = await db.Sessions.FirstOrDefaultAsync(s => s.JoinCode == code);

    if (session is null)
        return Results.NotFound(new { error = "Session not found."});
    
    if (!session.IsActive)
        return Results.Conflict(new {error = "Session is not active."});

    SessionResponse response = new(session.JoinCode, session.IsActive);
    return Results.Ok(response);
});

app.MapPost("/api/sessions/{code}/end", async (string code, ScribeDbContext db, IHubContext<SessionHub> hub) =>
{
    var session = await db.Sessions.FirstOrDefaultAsync(s => s.JoinCode == code);

    if (session is null)
        return Results.NotFound(new { error = "Session not found."});

    session.IsActive = false;
    await db.SaveChangesAsync();

    // Let every connected client know so they can return to the landing page cleanly,
    // instead of discovering the session is dead via a failed hub invocation.
    await hub.Clients.Group(code).SendAsync("SessionEnded");

    return Results.NoContent();
});

#endregion

#region TokenEndpoints

app.MapGet("/api/sessions/{code}/tokens", async (string code, ScribeDbContext db) =>
{
    var session = await db.Sessions.FirstOrDefaultAsync(s => s.JoinCode == code);

    if (session is null)
        return Results.NotFound(new { error = "Session not found."});

    if (!session.IsActive)
        return Results.Conflict(new {error = "Session is not active."});

    /* 
        Using AsNoTracking disables EFCore's entity tracking reducing the overhead. 
        We don't need it because we aren't going to be making any changes to the tokens from here. 
    */
    var tokens = await db.Tokens.AsNoTracking().Where(t => t.SessionId == session.SessionId).ToListAsync();
    return Results.Ok(tokens);
});

#endregion

#region CharacterEndpoints

app.MapGet("/api/sessions/{code}/characters", async (string code, ScribeDbContext db) =>
{
    var session = await db.Sessions.FirstOrDefaultAsync(s => s.JoinCode == code);

    if (session is null)
        return Results.NotFound(new { error = "Session not found."});

    if (!session.IsActive)
        return Results.Conflict(new {error = "Session is not active."});

    var characters = await db.Characters.AsNoTracking().Where(c => c.SessionId == session.SessionId).ToListAsync();
    return Results.Ok(characters);
});

#endregion

#region ChatEndpoints

app.MapGet("/api/sessions/{code}/log", async (string code, int? take, ScribeDbContext db) =>
{
    var session = await db.Sessions.FirstOrDefaultAsync(s => s.JoinCode == code);

    if (session is null)
        return Results.NotFound(new { error = "Session not found."});

    if (!session.IsActive)
        return Results.Conflict(new {error = "Session is not active."});

    // Pull the most recent N messages (default 50), then reverse so the client gets oldest -> newest.
    int limit = Math.Clamp(take ?? 50, 1, 200);
    var recent = await db.ChatMessages
        .AsNoTracking()
        .Where(m => m.SessionId == session.SessionId)
        .OrderByDescending(m => m.TimeStamp)
        .Take(limit)
        .ToListAsync();

    recent.Reverse();
    return Results.Ok(recent);
});

#endregion

#region BundleEndpoints

app.MapGet("/api/bundles/core/{category}", (string category, BundleService bundle) =>
{
    var entries = bundle.GetAll(category);
    if (entries is null)
        return Results.NotFound(new { error = "Bundle category not found."});
    return Results.Ok(entries);
});

app.MapGet("/api/bundles/core/{category}/{id}", (string category, string id, BundleService bundle) =>
{
    var entry = bundle.GetById(category, id);
    if (entry is null)
        return Results.NotFound(new { error = "Bundle entry not found."});
    return Results.Ok(entry);
});

#endregion

#region Helpers

static string GenerateJoinCode()
{
    const string codeChars = "ABCDEFGHIJKLMNOPQRSTUVWXYZ123456789";
    var rng = Random.Shared;
    return new(Enumerable.Range(0, 6).Select(_ => codeChars[rng.Next(codeChars.Length)]).ToArray());
}

#endregion

app.Run();

