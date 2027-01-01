import { zodResolver } from "@hookform/resolvers/zod"
import { SearchCheckIcon, SendIcon } from "lucide-react"
import { type ReactNode, useState } from "react"
import { useForm, useWatch } from "react-hook-form"
import { z } from "zod"
import { RequiredMark } from "@/components/FormSection"
import { Button } from "@/components/ui/button"
import { Card } from "@/components/ui/card"
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import { Form, FormControl, FormDescription, FormField, FormItem, FormLabel, FormMessage } from "@/components/ui/form"
import { Input } from "@/components/ui/input"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Textarea } from "@/components/ui/textarea"
import { cn } from "@/lib/utils"
import { fillable } from "@/pages/MoneyDocuments/lineForm"
import { useCheckSms, useSendSms } from "./api"
import { newTransactionId, wasNotSent, type NewSms, type SentSms, type SmsAccount } from "./types"

// "077 123 4567", "+94771234567" and "771234567" are all 771234567, the form Dialog takes.
const toMobile = (typed: string) => typed.replace(/[\s()-]/g, "").replace(/^(\+94|0094|94|0)(?=\d{9}$)/, "")

// One number per line, or separated by commas; each number once.
const splitNumbers = (value: string) => [...new Set(value.split(/[\n,;]/).map(toMobile).filter(Boolean))]

const invalidNumbers = (value: string) => splitNumbers(value).filter((mobile) => !/^7\d{8}$/.test(mobile))

function toNewSms(account: SmsAccount, transactionId: number, values: SmsValues): NewSms {
  return {
    account,
    transactionId,
    recipients: splitNumbers(values.recipients),
    message: values.message,
    sourceAddress: values.sourceAddress || undefined,
    paymentMethod: values.paymentMethod === "package" ? 4 : 0,
    pushNotificationUrl: values.pushNotificationUrl || undefined,
  }
}

const MAX_RECIPIENTS = 1000
const emptyValues: SmsValues = { recipients: "", message: "", sourceAddress: "", paymentMethod: "wallet", pushNotificationUrl: "" }

const schema = z.object({
  recipients: z
    .string()
    .refine((value) => splitNumbers(value).length > 0, "Enter at least one mobile number")
    .refine((value) => splitNumbers(value).length <= MAX_RECIPIENTS, `Up to ${MAX_RECIPIENTS} numbers at a time`)
    .refine((value) => invalidNumbers(value).length === 0, {
      error: ({ input }) => `Not a mobile number: ${invalidNumbers(String(input)).slice(0, 5).join(", ")}`,
    }),
  message: z.string().trim().min(1, "Enter the message").max(1600, "Up to 1600 characters"),
  sourceAddress: z.string().trim().max(11, "Up to 11 characters"),
  paymentMethod: z.enum(["wallet", "package"]),
  pushNotificationUrl: z
    .string()
    .trim()
    .refine((value) => value === "" || (/^https?:\/\//.test(value) && URL.canParse(value)), "Enter a full address starting with https://")
    .refine((value) => value === "" || /[?&]$/.test(value), "Must end with ? or &"),
})

type SmsValues = z.infer<typeof schema>

// The last message sent. `sent` is null when no answer came, so it may or may not have gone out. `status` is Dialog's
// answer to a check: undefined before one, null when it has no campaign for the message.
interface Outcome {
  transactionId: number
  sent: SentSms | null
  status?: string | null
}

interface SmsSectionProps {
  account: SmsAccount
  title: string
  description: string
}

interface OutcomePanelProps {
  outcome: Outcome
  checking: boolean
  onCheck: () => void
  onSendAgain: () => void
}

export function SmsPage() {
  return (
    <div className="mx-auto max-w-6xl space-y-5">
      <h1 className="text-2xl font-semibold tracking-tight">SMS</h1>
      <div className="grid items-start gap-5 lg:grid-cols-2">
        <SmsSection
          account="transactional"
          title="Transactional"
          description="About a customer's own order, payment, delivery or repair."
        />
        <SmsSection account="promotional" title="Promotional" description="Offers and marketing." />
      </div>
    </div>
  )
}

function SmsSection({ account, title, description }: SmsSectionProps) {
  const form = useForm<SmsValues>({ resolver: zodResolver(schema), defaultValues: emptyValues })
  const [transactionId, setTransactionId] = useState(newTransactionId)
  const [toConfirm, setToConfirm] = useState<NewSms | null>(null)
  const [outcome, setOutcome] = useState<Outcome | null>(null)
  const sendSms = useSendSms()
  const checkSms = useCheckSms()
  const [recipients, message] = useWatch({ control: form.control, name: ["recipients", "message"] })

  const mayHaveBeenSent = outcome !== null && outcome.sent === null && !outcome.status

  const locked = sendSms.isPending || mayHaveBeenSent

  const clearForm = () => {
    form.reset(emptyValues)
    setTransactionId(newTransactionId())
  }

  const send = (sms: NewSms) => {
    setToConfirm(null)
    setOutcome(null)
    sendSms.mutate(sms, {
      onSuccess: (sent) => {
        setOutcome({ transactionId: sms.transactionId, sent })
        clearForm()
      },
      onError: (error) => {
        // Dialog never takes the same id twice, so only a message that surely didn't go out gets a new one.
        if (wasNotSent(error)) setTransactionId(newTransactionId())
        else setOutcome({ transactionId: sms.transactionId, sent: null })
      },
    })
  }

  const check = (checked: Outcome) =>
    checkSms.mutate(
      { account, transactionId: checked.transactionId },
      {
        onSuccess: ({ campaignStatus }) => {
          setOutcome({ ...checked, status: campaignStatus })
          if (mayHaveBeenSent && campaignStatus) clearForm()
        },
      },
    )

  const allowSendingAgain = () => {
    setOutcome(null)
    setTransactionId(newTransactionId())
  }

  return (
    <Card className="gap-5 p-5 shadow-card">
      <div>
        <h2 className="text-lg font-semibold">{title}</h2>
        <p className="text-sm text-muted-foreground">{description}</p>
      </div>
      <Form {...form}>
        <form onSubmit={form.handleSubmit((values) => setToConfirm(toNewSms(account, transactionId, values)))}>
          <fieldset disabled={locked} className="space-y-4">
            <FormField
              control={form.control}
              name="recipients"
              render={({ field }) => (
                <FormItem>
                  <FieldLabel required>Mobile numbers</FieldLabel>
                  <FormControl>
                    <Textarea className={cn(fillable, "max-h-60")} inputMode="tel" placeholder={"0771234567\n0712345678"} {...field} />
                  </FormControl>
                  <FormDescription className="text-xs">
                    One per line, or separated by commas. {splitNumbers(recipients).length} of {MAX_RECIPIENTS}.
                  </FormDescription>
                  <FormMessage />
                </FormItem>
              )}
            />
            <FormField
              control={form.control}
              name="message"
              render={({ field }) => (
                <FormItem>
                  <FieldLabel required>Message</FieldLabel>
                  <FormControl>
                    <Textarea className={cn(fillable, "max-h-80 min-h-28")} placeholder="Your order is ready to collect." {...field} />
                  </FormControl>
                  <FormDescription className="text-xs">{message.trim().length} characters. Long messages cost more.</FormDescription>
                  <FormMessage />
                </FormItem>
              )}
            />
            <div className="grid gap-4 sm:grid-cols-2">
              <FormField
                control={form.control}
                name="sourceAddress"
                render={({ field }) => (
                  <FormItem>
                    <FieldLabel>Sender name (mask)</FieldLabel>
                    <FormControl>
                      <Input className={fillable} placeholder="Account's default" {...field} />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />
              <FormField
                control={form.control}
                name="paymentMethod"
                render={({ field }) => (
                  <FormItem>
                    <FieldLabel>Pay with</FieldLabel>
                    <Select value={field.value} onValueChange={field.onChange} disabled={locked}>
                      <FormControl>
                        <SelectTrigger className={cn(fillable, "w-full")}>
                          <SelectValue />
                        </SelectTrigger>
                      </FormControl>
                      <SelectContent>
                        <SelectItem value="wallet">eSMS wallet</SelectItem>
                        <SelectItem value="package">eSMS package</SelectItem>
                      </SelectContent>
                    </Select>
                    <FormMessage />
                  </FormItem>
                )}
              />
            </div>
            <FormField
              control={form.control}
              name="pushNotificationUrl"
              render={({ field }) => (
                <FormItem>
                  <FieldLabel>Delivery report URL</FieldLabel>
                  <FormControl>
                    <Input className={fillable} inputMode="url" placeholder="https://example.com/sms-report?" {...field} />
                  </FormControl>
                  <FormDescription className="text-xs">Dialog calls this address with each number's delivery. Usually left empty.</FormDescription>
                  <FormMessage />
                </FormItem>
              )}
            />
            <div className="flex justify-end">
              <Button type="submit" variant="strong" className="h-10 px-4">
                <SendIcon />
                {sendSms.isPending ? "Sending…" : "Send"}
              </Button>
            </div>
          </fieldset>
        </form>
      </Form>
      {outcome && (
        <OutcomePanel
          outcome={outcome}
          checking={checkSms.isPending}
          onCheck={() => check(outcome)}
          onSendAgain={allowSendingAgain}
        />
      )}
      <Dialog open={toConfirm !== null} onOpenChange={(open) => !open && setToConfirm(null)}>
        {toConfirm && (
          <DialogContent>
            <DialogHeader>
              <DialogTitle>
                Send this {account} SMS to {toConfirm.recipients.length} {toConfirm.recipients.length === 1 ? "number" : "numbers"}?
              </DialogTitle>
              <DialogDescription>
                From {toConfirm.sourceAddress ?? "the account's default sender"}, paid from the eSMS{" "}
                {toConfirm.paymentMethod === 4 ? "package" : "wallet"}. A sent SMS can't be taken back.
              </DialogDescription>
            </DialogHeader>
            <p className="max-h-60 overflow-y-auto rounded-lg border bg-muted/50 p-3 text-sm break-words whitespace-pre-wrap">
              {toConfirm.message}
            </p>
            <DialogFooter>
              <DialogClose asChild>
                <Button variant="outline">Cancel</Button>
              </DialogClose>
              <Button onClick={() => send(toConfirm)}>Send</Button>
            </DialogFooter>
          </DialogContent>
        )}
      </Dialog>
    </Card>
  )
}

function OutcomePanel({ outcome: { transactionId, sent, status }, checking, onCheck, onSendAgain }: OutcomePanelProps) {
  const isUnknown = sent === null && !status

  const figures = [
    ["Message ID", String(transactionId)],
    ["Campaign", sent?.campaignId],
    ["Cost (LKR)", sent?.campaignCost],
    ["Wallet balance (LKR)", sent?.walletBalance],
    ["Repeated numbers removed", sent?.duplicatesRemoved],
    ["Invalid numbers removed", sent?.invalidNumbers],
    ["Numbers blocking this sender", sent?.maskBlockedNumbers],
    ["Status at Dialog", status],
  ].filter(([, value]) => value)

  return (
    <div
      role="status"
      className={cn("space-y-3 rounded-lg border p-4 text-sm", isUnknown ? "border-destructive/40 bg-destructive/5" : "bg-muted/50")}
    >
      <p className={cn("font-medium", isUnknown && "text-destructive")}>
        {isUnknown ? "This message may have been sent" : "Dialog accepted the message"}
      </p>
      {isUnknown && (
        <p>
          {status === null
            ? "Dialog has no record of it. If you sent it only just now, wait a few minutes and check once more before sending it again."
            : "No answer came back. Wait a few minutes, then check its status. Sending is locked until then, so nobody gets it twice."}
        </p>
      )}
      <dl className="grid grid-cols-2 gap-x-4 gap-y-1">
        {figures.map(([label, value]) => (
          <div key={label} className="contents">
            <dt className="text-muted-foreground">{label}</dt>
            <dd className="break-words tabular-nums">{value}</dd>
          </div>
        ))}
      </dl>
      <div className="flex flex-wrap gap-2">
        <Button variant="outline" size="sm" disabled={checking} onClick={onCheck}>
          <SearchCheckIcon />
          {checking ? "Checking…" : "Check status"}
        </Button>
        {isUnknown && status === null && (
          <Button variant="outline" size="sm" disabled={checking} onClick={onSendAgain}>
            Allow sending again
          </Button>
        )}
      </div>
    </div>
  )
}

function FieldLabel({ required, children }: { required?: boolean; children: ReactNode }) {
  return (
    <FormLabel className="text-xs font-normal text-muted-foreground">
      {children}
      {required && <RequiredMark />}
    </FormLabel>
  )
}
