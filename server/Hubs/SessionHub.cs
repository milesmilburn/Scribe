using System.Reflection.Metadata;
using System.Text.RegularExpressions;
using D20Tek.DiceNotation;
using D20Tek.DiceNotation.DieRoller;
using Microsoft.AspNetCore.SignalR;
using Microsoft.EntityFrameworkCore;

public class SessionHub : Hub
{
    private readonly ScribeDbContext _db;
    private readonly PresenceTracker _presence;

    private const double MapWidth = 1000;
    private const double MapHeight = 1000;
    private const int MaxLabelLength = 24;
    private const int MaxNotationLength = 64;
    private const int MaxRollLabelLength = 64;
    private const int MaxChatLength = 500;
    private const int MaxCharacterNameLength = 40;

    public SessionHub(ScribeDbContext db, PresenceTracker presence)
    {
        _db = db;
        _presence = presence;
    }

    public async Task JoinSession(string code, string displayName, string? gmToken)
    {
        var name = displayName?.Trim();
        if (string.IsNullOrEmpty(name) || name.Length > 24)
            throw new HubException("Invalid display name.");


        var session = await _db.Sessions.FirstOrDefaultAsync(s => s.JoinCode == code && s.IsActive);
        if (session is null) throw new HubException("Session not found or has ended.");

        bool isGm = !string.IsNullOrEmpty(gmToken) && gmToken == session.GmToken;

        await Groups.AddToGroupAsync(Context.ConnectionId, code);

        Context.Items["code"] = code;
        Context.Items["sessionId"] = session.SessionId;
        Context.Items["displayName"] = name;
        Context.Items["isGm"] = isGm;

        _presence.Add(code, Context.ConnectionId, name);
        await Clients.Group(code).SendAsync("PlayersChanged", _presence.List(code));
    }

    #region TokenMethods

    public async Task PlaceToken(double x, double y, string label, string color, int? characterId)
    {
        var session = await RequireGmSessionAsync();

        if (!ValidatePosition(x, y))
            throw new HubException("Position is outside of the map bounds.");

        if (!ValidateHexColor(color))
            throw new HubException("Color is not a valid hex value.");

        string trimmedLabel = ValidateLabel(label);

        // If the token is being tied to a character, make sure that character belongs
        // to this session — otherwise a GM could link tokens across sessions.
        if (characterId.HasValue)
        {
            var exists = await _db.Characters
                .AnyAsync(c => c.CharacterId == characterId.Value && c.SessionId == session.SessionId);
            if (!exists)
                throw new HubException("Character not found in this session.");
        }

        Token newToken = new Token
        {
            SessionId = session.SessionId,
            CharacterId = characterId,
            Label = trimmedLabel,
            Color = color.ToLower(),
            X = x,
            Y = y
        };

        _db.Tokens.Add(newToken);
        await _db.SaveChangesAsync();

        await Clients.Group(session.JoinCode).SendAsync("TokenPlaced", newToken);
    }

    public async Task MoveToken(int tokenId, double x, double y)
    {
        var session = await RequireGmSessionAsync();

        if (!ValidatePosition(x, y))
            throw new HubException("Position is outside of the map bounds.");

        // Get token, modify its position, save to db, broadcast
        var token = await _db.Tokens.FirstOrDefaultAsync(t => t.TokenId == tokenId && t.SessionId == session.SessionId);
        if(token is null)
            throw new HubException("Token not found.");

        token.X = x;
        token.Y = y;

        await _db.SaveChangesAsync();

        await Clients.Group(session.JoinCode).SendAsync("TokenMoved", token);
    }

    public async Task RemoveToken(int tokenId)
    {
        var session = await RequireGmSessionAsync();

        // Get token, modify its position, save to db, broadcast
        var token = await _db.Tokens.FirstOrDefaultAsync(t => t.TokenId == tokenId && t.SessionId == session.SessionId);
        if(token is null)
            throw new HubException("Token not found.");

        _db.Tokens.Remove(token);
        await _db.SaveChangesAsync();

        await Clients.Group(session.JoinCode).SendAsync("TokenRemoved", tokenId);
    }

    #endregion

    #region ToolMethods

    public async Task Ping(double x, double y)
    {
        var session = await RequireJoinedSessionAsync();
        var senderName = RequireDisplayName();

        if (!ValidatePosition(x, y))
            throw new HubException("Ping is outside of the map bounds.");

        // Pings are transient — not persisted. We just fan out {senderName, x, y}
        // and let each client render + auto-dismiss on their end.
        await Clients.Group(session.JoinCode).SendAsync("Pinged", new { senderName, x, y });
    }

    #endregion

    #region DiceAndChatMethods

    public async Task RollDice(string notation, string? label)
    {
        var session = await RequireJoinedSessionAsync();
        var senderName = RequireDisplayName();

        string trimmedNotation = ValidateDiceNotation(notation);
        string? trimmedLabel = ValidateOptionalLabel(label);

        // Evaluate the dice expression. New Dice() per call keeps it thread-safe across concurrent hub invocations.
        DiceResult result;
        try
        {
            IDice dice = new Dice();
            result = dice.Roll(trimmedNotation, new RandomDieRoller());
        }
        catch (Exception)
        {
            throw new HubException("Invalid dice notation.");
        }

        string prefix = string.IsNullOrEmpty(trimmedLabel) ? "" : $"{trimmedLabel}: ";
        string content = $"{prefix}{result.DiceExpression} = {result.Value}";

        ChatMessage message = new ChatMessage
        {
            SessionId = session.SessionId,
            SenderName = senderName,
            Content = content,
            TimeStamp = DateTime.UtcNow,
            IsRollResult = true
        };

        _db.ChatMessages.Add(message);
        await _db.SaveChangesAsync();

        await Clients.Group(session.JoinCode).SendAsync("RollResultPosted", message);
    }

    public async Task PostChatMessage(string content)
    {
        var session = await RequireJoinedSessionAsync();
        var senderName = RequireDisplayName();

        string trimmed = content?.Trim() ?? "";
        if (string.IsNullOrEmpty(trimmed))
            throw new HubException("Message can't be empty.");
        if (trimmed.Length > MaxChatLength)
            throw new HubException($"Message must be {MaxChatLength} characters or fewer.");

        ChatMessage message = new ChatMessage
        {
            SessionId = session.SessionId,
            SenderName = senderName,
            Content = trimmed,
            TimeStamp = DateTime.UtcNow,
            IsRollResult = false
        };

        _db.ChatMessages.Add(message);
        await _db.SaveChangesAsync();

        await Clients.Group(session.JoinCode).SendAsync("ChatMessagePosted", message);
    }

    #endregion

    #region CharacterMethods

    public async Task CreateCharacter(string name, bool asNpc)
    {
        var session = await RequireJoinedSessionAsync();
        var isGm = IsGm();

        string trimmedName = ValidateCharacterName(name);

        // Only the GM can create NPCs (characters with no owner).
        if (asNpc && !isGm)
            throw new HubException("Only the GM can create NPCs.");

        string ownerName = asNpc ? "" : RequireDisplayName();

        // Non-GM players own exactly one character per session.
        if (!asNpc)
        {
            var existing = await _db.Characters
                .FirstOrDefaultAsync(c => c.SessionId == session.SessionId && c.OwnerName == ownerName);
            if (existing is not null)
                throw new HubException("You already have a character in this session.");
        }

        Character character = new Character
        {
            SessionId = session.SessionId,
            OwnerName = ownerName,
            Name = trimmedName,
            HitPoints = 10,
            ArmorClass = 10,
            Strength = 10,
            Dexterity = 10,
            Constitution = 10,
            Intelligence = 10,
            Wisdom = 10,
            Charisma = 10,
            ClassId = 0,
            InventoryIds = new List<int>()
        };

        _db.Characters.Add(character);
        await _db.SaveChangesAsync();

        await Clients.Group(session.JoinCode).SendAsync("CharacterCreated", character);
    }

    public async Task UpdateCharacter(int characterId, CharacterUpdate patch)
    {
        var session = await RequireJoinedSessionAsync();

        var character = await _db.Characters
            .FirstOrDefaultAsync(c => c.CharacterId == characterId && c.SessionId == session.SessionId);
        if (character is null)
            throw new HubException("Character not found.");

        // Owners can edit their own; the GM can edit anyone's.
        if (!IsGm() && character.OwnerName != RequireDisplayName())
            throw new HubException("You can't edit this character.");

        if (patch.Name is not null) character.Name = ValidateCharacterName(patch.Name);
        if (patch.HitPoints.HasValue) character.HitPoints = patch.HitPoints.Value;
        if (patch.ArmorClass.HasValue) character.ArmorClass = patch.ArmorClass.Value;
        if (patch.Strength.HasValue) character.Strength = patch.Strength.Value;
        if (patch.Dexterity.HasValue) character.Dexterity = patch.Dexterity.Value;
        if (patch.Constitution.HasValue) character.Constitution = patch.Constitution.Value;
        if (patch.Intelligence.HasValue) character.Intelligence = patch.Intelligence.Value;
        if (patch.Wisdom.HasValue) character.Wisdom = patch.Wisdom.Value;
        if (patch.Charisma.HasValue) character.Charisma = patch.Charisma.Value;
        if (patch.ClassId.HasValue) character.ClassId = patch.ClassId.Value;
        if (patch.InventoryIds is not null) character.InventoryIds = patch.InventoryIds;

        await _db.SaveChangesAsync();

        await Clients.Group(session.JoinCode).SendAsync("CharacterUpdated", character);
    }

    public async Task RemoveCharacter(int characterId)
    {
        var session = await RequireGmSessionAsync();

        var character = await _db.Characters
            .FirstOrDefaultAsync(c => c.CharacterId == characterId && c.SessionId == session.SessionId);
        if (character is null)
            throw new HubException("Character not found.");

        _db.Characters.Remove(character);
        await _db.SaveChangesAsync();

        await Clients.Group(session.JoinCode).SendAsync("CharacterRemoved", characterId);
    }

    #endregion

    public override async Task OnDisconnectedAsync(Exception? exception)
    {
        if (Context.Items.TryGetValue("code", out var c) && c is string code)
        {
            _presence.Remove(code, Context.ConnectionId);
            await Clients.Group(code).SendAsync("PlayersChanged", _presence.List(code));
        }
        await base.OnDisconnectedAsync(exception);
    }

    #region Validation

    private async Task<Session> RequireGmSessionAsync()
    {
        // Validate GM
        if (!IsGm())
            throw new HubException("Only the GM can do that.");

        return await RequireJoinedSessionAsync();
    }

    private async Task<Session> RequireJoinedSessionAsync()
    {
        // Guard to prevent calling before actually joining a session
        if (!Context.Items.TryGetValue("code", out var c) || c is not string code)
            throw new HubException("You haven't joined a session.");

        // Validate session
        var session = await _db.Sessions.FirstOrDefaultAsync(s => s.JoinCode == code && s.IsActive);
        if (session is null)
            throw new HubException("Session not found or has ended.");

        return session;
    }

    private bool IsGm()
    {
        return Context.Items.TryGetValue("isGm", out var gm) && gm is true;
    }

    private string RequireDisplayName()
    {
        if (!Context.Items.TryGetValue("displayName", out var d) || d is not string name || string.IsNullOrEmpty(name))
            throw new HubException("You haven't joined a session.");
        return name;
    }

    private bool ValidatePosition(double x, double y)
    {
        return x > 0 && x < MapWidth && y > 0 && y < MapHeight;
    }

    private bool ValidateHexColor(string color)
    {
        if (string.IsNullOrEmpty(color)) return false;

        // Found this regex snippet online
        Regex HexColorRegex = new Regex(@"^#([A-Fa-f0-9]{6})$", RegexOptions.Compiled);

        return HexColorRegex.IsMatch(color);
    }

    private string ValidateLabel(string label)
    {
        var trimmed = label?.Trim();

        if (string.IsNullOrEmpty(trimmed))
            throw new HubException("Token label can't be empty.");

        if (trimmed.Length > MaxLabelLength)
            throw new HubException($"Token label must be {MaxLabelLength} characters or fewer.");

        return trimmed;
    }

    private string ValidateDiceNotation(string notation)
    {
        var trimmed = notation?.Trim();

        if (string.IsNullOrEmpty(trimmed))
            throw new HubException("Dice notation can't be empty.");

        if (trimmed.Length > MaxNotationLength)
            throw new HubException($"Dice notation must be {MaxNotationLength} characters or fewer.");

        return trimmed;
    }

    private string? ValidateOptionalLabel(string? label)
    {
        var trimmed = label?.Trim();
        if (string.IsNullOrEmpty(trimmed)) return null;
        if (trimmed.Length > MaxRollLabelLength)
            throw new HubException($"Roll label must be {MaxRollLabelLength} characters or fewer.");
        return trimmed;
    }

    private string ValidateCharacterName(string name)
    {
        var trimmed = name?.Trim();

        if (string.IsNullOrEmpty(trimmed))
            throw new HubException("Character name can't be empty.");

        if (trimmed.Length > MaxCharacterNameLength)
            throw new HubException($"Character name must be {MaxCharacterNameLength} characters or fewer.");

        return trimmed;
    }

    #endregion
}
