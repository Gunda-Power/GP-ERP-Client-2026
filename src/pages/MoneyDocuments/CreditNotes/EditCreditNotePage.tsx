import { useNavigate, useParams } from "react-router-dom"
import { PageLoader } from "@/components/PageLoader"
import { QueryError } from "@/components/StatusView"
import { TopBarActions } from "@/components/TopBarActions"
import { BackButton } from "@/components/TopBarButton"
import { useCreditableInvoiceOfNote, useCreditNote, useUpdateCreditNote } from "./api"
import { CreditNoteForm } from "./CreateCreditNotePage"
import { isEditable, type CreditNote } from "./types"

export function EditCreditNotePage() {
  const { id = "" } = useParams()
  const note = useCreditNote(id)

  return (
    <div className="space-y-4">
      <TopBarActions>
        <BackButton to={`/credit-notes/${id}`} label="Credit note" />
      </TopBarActions>
      {note.isPending ? (
        <PageLoader />
      ) : note.isError ? (
        <QueryError error={note.error} />
      ) : !isEditable(note.data) ? (
        // The server refuses the edit too; say why instead of showing a form that can't be saved.
        <p className="text-sm text-muted-foreground">Only a pending or rejected credit note can be edited.</p>
      ) : (
        <EditForm note={note.data} />
      )}
    </div>
  )
}

function EditForm({ note }: { note: CreditNote }) {
  const navigate = useNavigate()
  const invoice = useCreditableInvoiceOfNote(String(note.id))
  const updateNote = useUpdateCreditNote()

  if (!invoice.data) return invoice.isError ? <QueryError error={invoice.error} /> : <PageLoader />

  return (
    <CreditNoteForm
      title={`Edit credit note ${note.creditNoteNumber}`}
      // Saving a rejected one sends it for approval again.
      submitLabel={note.status === "rejected" ? "Save & resubmit" : "Save changes"}
      pending={updateNote.isPending}
      invoice={invoice.data}
      note={note}
      onSubmit={(fields) => updateNote.mutateAsync({ id: note.id, ...fields }).then(() => navigate(`/credit-notes/${note.id}`, { replace: true }))}
    />
  )
}
