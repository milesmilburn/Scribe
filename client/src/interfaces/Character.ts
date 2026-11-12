export interface Character {
    characterId: number,
    sessionId: number,
    ownerName: string,
    name: string,
    hitPoints: number,
    armorClass: number,
    strength: number,
    dexterity: number,
    constitution: number,
    intelligence: number,
    wisdom: number,
    charisma: number,
    classId: number,
    inventoryIds: number[]
}

export type CharacterUpdate = Partial<Omit<Character, "characterId" | "sessionId" | "ownerName">>;
