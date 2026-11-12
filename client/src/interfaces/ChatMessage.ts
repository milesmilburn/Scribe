export interface ChatMessage {
    chatMessageId: number,
    sessionId: number,
    senderName: string,
    content: string,
    timeStamp: string,
    isRollResult: boolean
}
