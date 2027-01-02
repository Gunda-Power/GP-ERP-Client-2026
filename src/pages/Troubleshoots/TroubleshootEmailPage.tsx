import { zodResolver } from "@hookform/resolvers/zod"
import { PaperclipIcon, SendIcon, TriangleAlertIcon } from "lucide-react"
import { useForm } from "react-hook-form"
import { useNavigate, useParams } from "react-router-dom"
import { z } from "zod"
import { useCan } from "@/app/auth"
import { RequiredMark } from "@/components/FormSection"
import { PageLoader } from "@/components/PageLoader"
import { QueryError } from "@/components/StatusView"
import { TopBarActions } from "@/components/TopBarActions"
import { BackButton, TopBarButton } from "@/components/TopBarButton"
import { Button } from "@/components/ui/button"
import { Card } from "@/components/ui/card"
import { Form, FormControl, FormField, FormItem, FormLabel, FormMessage } from "@/components/ui/form"
import { Input } from "@/components/ui/input"
import { Textarea } from "@/components/ui/textarea"
import { cn } from "@/lib/utils"
import { fillable } from "@/pages/MoneyDocuments/lineForm"
import { useEmailDraft, useSendEmail, useTroubleshoot } from "./api"
import { allows, isEmail, splitEmails, type EmailDraft, type Troubleshoot } from "./types"

const backCardClass = "absolute inset-x-0 top-0 h-14 overflow-hidden rounded-2xl shadow-md shadow-primary/20"
const backCardFadeClass = "h-full bg-linear-to-r from-transparent via-card/35 to-card/70"
const glassCardClass =
  "relative gap-0 overflow-hidden border-white/60 bg-card/75 py-0 shadow-2xl shadow-primary/15 inset-shadow-sm inset-shadow-white/70 backdrop-blur-xl dark:border-white/10 dark:bg-card/70 dark:shadow-black/40 dark:inset-shadow-white/10"
const glassEdgeClass =
  "pointer-events-none absolute inset-x-0 top-0 h-px bg-linear-to-r from-transparent via-primary/60 to-transparent"

// What the server takes (sendEmailBody in troubleshoots.schema.ts).
const MAX_CC = 30

const schema = z.object({
  to: z.string().trim().min(1, "Type the customer's email address").pipe(z.email("Not an email address")),
  // Typed as a list; each address is checked so the wrong one can be named.
  cc: z.string().superRefine((text, ctx) => {
    const addresses = splitEmails(text)
    const wrong = addresses.filter((address) => !isEmail(address))
    if (wrong.length > 0) ctx.addIssue({ code: "custom", message: `Not an email address: ${wrong.join(", ")}` })
    else if (addresses.length > MAX_CC) ctx.addIssue({ code: "custom", message: `Up to ${MAX_CC} addresses` })
  }),
  subject: z.string().trim().min(1, "Type the subject").max(300, "Up to 300 characters"),
  body: z.string().trim().min(1, "Type the message").max(20_000, "Up to 20,000 characters"),
})

type EmailValues = z.infer<typeof schema>

interface EmailFormProps {
  troubleshoot: Troubleshoot
  draft: EmailDraft
  back: { to: string; label: string }
}

// The Send Email page (old replacementEmailPage.js): the replacement email to the customer, as the server would send
// it, to check and change before sending. The acceptance letter and the After Sales signature are added by the server.
export function TroubleshootEmailPage() {
  const { id = "" } = useParams()
  const can = useCan()
  const troubleshoot = useTroubleshoot(id)

  const allowed = troubleshoot.data !== undefined && allows("sendEmail", troubleshoot.data.status)

  // Sent once; again only by someone who may resend it (plan D28).
  const alreadySent = troubleshoot.data?.emailSentAt != null && !can("TROUBLESHOOTS.RESEND_EMAIL")

  const canSend = allowed && !alreadySent

  const draft = useEmailDraft(id, canSend)

  const back = { to: `/troubleshoots/${id}`, label: "Troubleshoot" }

  if (troubleshoot.isPending || troubleshoot.isError || !canSend || draft.isPending || draft.isError) {
    return (
      <div className="space-y-4">
        <TopBarActions>
          <BackButton to={back.to} label={back.label} />
        </TopBarActions>
        {troubleshoot.isError ? (
          <QueryError error={troubleshoot.error} />
        ) : troubleshoot.data && !allowed ? (
          <p className="text-sm text-muted-foreground">The replacement email can be sent once the replacement is confirmed, until the claim is cancelled.</p>
        ) : troubleshoot.data?.emailSentAt && alreadySent ? (
          <p className="text-sm text-muted-foreground">
            The replacement email was already sent to {troubleshoot.data.emailTo}. It is sent once: to send it again (e.g. to another address), ask
            someone who may resend it.
          </p>
        ) : draft.isError ? (
          <QueryError error={draft.error} />
        ) : (
          <PageLoader />
        )}
      </div>
    )
  }

  return <EmailForm troubleshoot={troubleshoot.data} draft={draft.data} back={back} />
}

// Mounts once the draft has loaded, so the form starts with it.
function EmailForm({ troubleshoot, draft, back }: EmailFormProps) {
  const navigate = useNavigate()
  const send = useSendEmail()

  const form = useForm<EmailValues>({
    resolver: zodResolver(schema),
    defaultValues: { to: draft.to ?? "", cc: draft.cc.join("\n"), subject: draft.subject, body: draft.body },
  })

  const hasErrors = Object.keys(form.formState.errors).length > 0

  const sendDisabled = send.isPending || !draft.configured

  const submit = (values: EmailValues) =>
    send.mutate(
      { id: troubleshoot.id, to: values.to.toLowerCase(), cc: splitEmails(values.cc), subject: values.subject, body: values.body },
      { onSuccess: () => navigate(back.to, { replace: true }) },
    )

  return (
    <Form {...form}>
      <TopBarActions>
        <BackButton to={back.to} label={back.label} />
        <TopBarButton
          tone="main"
          type="submit"
          form="troubleshoot-email-form"
          icon={SendIcon}
          label={send.isPending ? "Sending…" : "Send email"}
          disabled={sendDisabled}
        />
      </TopBarActions>
      <form id="troubleshoot-email-form" onSubmit={form.handleSubmit(submit)} className="mx-auto max-w-4xl space-y-5">
        <h1 className="text-2xl font-semibold tracking-tight">Replacement email for {troubleshoot.troubleshootNumber}</h1>
        {!draft.configured && (
          <div role="alert" className="flex gap-3 rounded-lg border border-chart-3/40 bg-chart-3/10 p-4 text-sm">
            <TriangleAlertIcon className="mt-0.5 size-4 shrink-0 text-chart-3" />
            <div className="space-y-1">
              <p className="font-medium">You can't send this email yet</p>
              <p>The server isn't set up to send email. Please ask your administrator to set up its mail settings.</p>
            </div>
          </div>
        )}
        {troubleshoot.emailSentAt && (
          <p className="text-sm text-muted-foreground">
            Already sent to {troubleshoot.emailTo}. Sending it again doesn't change the claim; every one sent is in its history.
          </p>
        )}
        <div className="relative pt-3">
          <div aria-hidden className={cn(backCardClass, "bg-primary")}>
            <div className={backCardFadeClass} />
          </div>
          <Card className={glassCardClass}>
            <div className={glassEdgeClass} />
            <div className="flex flex-col gap-4 p-5 text-sm sm:p-8">
              <div className="grid gap-x-4 gap-y-1 sm:grid-cols-[6rem_1fr]">
                <p className="text-muted-foreground">From</p>
                <p>{draft.from}</p>
              </div>
              <FormField
                control={form.control}
                name="to"
                render={({ field }) => (
                  <FormItem className="grid items-start gap-x-4 gap-y-2 sm:grid-cols-[6rem_1fr]">
                    <FormLabel className="gap-0.5 font-normal text-muted-foreground sm:pt-2.5">
                      To
                      <RequiredMark />
                    </FormLabel>
                    <div className="space-y-1.5">
                      <FormControl>
                        <Input className={fillable} inputMode="email" placeholder="e.g. customer@example.com" {...field} />
                      </FormControl>
                      <FormMessage />
                    </div>
                  </FormItem>
                )}
              />
              <FormField
                control={form.control}
                name="cc"
                render={({ field }) => (
                  <FormItem className="grid items-start gap-x-4 gap-y-2 sm:grid-cols-[6rem_1fr]">
                    <FormLabel className="gap-0.5 font-normal text-muted-foreground sm:pt-2.5">
                      Copy to
                    </FormLabel>
                    <div className="space-y-1.5">
                      <FormControl>
                        <Textarea className={fillable} rows={3} inputMode="email" placeholder="One address per line" {...field} />
                      </FormControl>
                      <p className="text-xs text-muted-foreground">Filled in from Admin → Company settings&apos; after-sales list and the sales manager.</p>
                      <FormMessage />
                    </div>
                  </FormItem>
                )}
              />
              <FormField
                control={form.control}
                name="subject"
                render={({ field }) => (
                  <FormItem className="grid items-start gap-x-4 gap-y-2 sm:grid-cols-[6rem_1fr]">
                    <FormLabel className="gap-0.5 font-normal text-muted-foreground sm:pt-2.5">
                      Subject
                      <RequiredMark />
                    </FormLabel>
                    <div className="space-y-1.5">
                      <FormControl>
                        <Input className={cn(fillable, "font-medium")} {...field} />
                      </FormControl>
                      <FormMessage />
                    </div>
                  </FormItem>
                )}
              />
              <FormField
                control={form.control}
                name="body"
                render={({ field }) => (
                  <FormItem className="border-t pt-5">
                    <FormLabel className="font-semibold">
                      Message
                      <RequiredMark />
                    </FormLabel>
                    <FormControl>
                      <Textarea className={cn(fillable, "leading-relaxed")} rows={18} {...field} />
                    </FormControl>
                    <p className="text-xs text-muted-foreground">
                      Plain text: a blank line starts a new paragraph. The After Sales signature is added when it is sent.
                    </p>
                    <FormMessage />
                  </FormItem>
                )}
              />
              <p className="flex items-center gap-2 rounded-lg border px-3 py-2.5">
                <PaperclipIcon className="size-4 shrink-0 text-muted-foreground" />
                <span className="text-muted-foreground">Attached:</span>
                {draft.attachmentName}
              </p>
            </div>
          </Card>
        </div>
        {/* Also in the top bar: here it's where someone reading the email from top to bottom ends up. */}
        <div className="flex flex-wrap items-center justify-end gap-3">
          {hasErrors && <p className="text-sm text-destructive">Fill in the fields marked in red above.</p>}
          <Button type="submit" variant="positive" size="lg" disabled={sendDisabled}>
            <SendIcon />
            {send.isPending ? "Sending…" : "Send email"}
          </Button>
        </div>
      </form>
    </Form>
  )
}
