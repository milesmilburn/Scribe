export interface Token {
    tokenId: number,
    sessionId: number,
    characterId: number | null,
    mapId: number,
    x: number,
    y: number,
    label: string,
    color: string
}