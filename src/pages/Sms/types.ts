import { ApiError } from "@/lib/http"

export type SmsAccount = "transactional" | "promotional"

export interface NewSms {
  account: SmsAccount
  transactionId: number
  // 9 digits each, e.g. 771234567.
  recipients: string[]
  message: string
  sourceAddress?: string
  // 0 = wallet, 4 = package.
  paymentMethod?: 0 | 4
  pushNotificationUrl?: string
}

export interface SmsReference {
  account: SmsAccount
  transactionId: number
}

// Dialog's figures as text, exactly as it sent them.
export interface SentSms {
  transactionId: number
  comment: string | null
  campaignId: string | null
  campaignCost: string | null
  walletBalance: string | null
  duplicatesRemoved: string | null
  invalidNumbers: string | null
  maskBlockedNumbers: string | null
}

export interface CheckedSms {
  // pending, running or completed; null when Dialog has no campaign for the message.
  campaignStatus: string | null
}

// The server's answers that mean the message did not go out (GP-ERP-Server/src/modules/system/sms/sms.errors.ts and its
// own request checks).
const notSentCodes = ["VALIDATION_ERROR", "UNAUTHENTICATED", "FORBIDDEN", "SMS_NOT_SET_UP", "SMS_LOGIN_FAILED", "SMS_NOT_SENT"]

// Any other failure, a lost connection included, may be a message that did go out.
export const wasNotSent = (error: Error) => error instanceof ApiError && notSentCodes.includes(error.code)

// Dialog needs a whole number of at most 18 digits it has never seen: the time and 3 random digits.
export const newTransactionId = () => Date.now() * 1000 + Math.floor(Math.random() * 1000)
