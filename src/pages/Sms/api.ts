import { useMutation } from "@tanstack/react-query"
import { toast } from "sonner"
import { http } from "@/lib/http"
import { wasNotSent, type CheckedSms, type NewSms, type SentSms, type SmsReference } from "./types"

export async function sendSms(sms: NewSms): Promise<SentSms> {
  const { data } = await http.post<SentSms>("/sms/send", sms)
  return data
}

export async function checkSms(reference: SmsReference): Promise<CheckedSms> {
  const { data } = await http.post<CheckedSms>("/sms/check", reference)
  return data
}

export function useSendSms() {
  return useMutation({
    mutationFn: sendSms,
    // Never sent twice, and never later by itself: by default a mutation made offline waits and runs on reconnecting.
    retry: false,
    networkMode: "always",
    onSuccess: () => {
      toast.success("Dialog accepted the message")
    },
    onError: (error, sms) => {
      toast.error(wasNotSent(error) ? error.message : `Message ${sms.transactionId} may have been sent. Check its status before sending again.`)
    },
  })
}

export function useCheckSms() {
  return useMutation({
    mutationFn: checkSms,
    networkMode: "always",
    onError: (error) => {
      toast.error(error.message)
    },
  })
}
