import { zodResolver } from "@hookform/resolvers/zod"
import { PaperclipIcon, PlusIcon, SaveIcon, UploadIcon, XIcon } from "lucide-react"
import { type ChangeEvent, type ComponentProps, type ReactNode, useId, useMemo, useRef, useState } from "react"
import { useFieldArray, useForm, useFormContext, useWatch } from "react-hook-form"
import { useNavigate } from "react-router-dom"
import { toast } from "sonner"
import { z } from "zod"
import { COUNTRIES } from "@/app/countries"
import { useSettings } from "@/app/settings"
import { RequiredMark } from "@/components/FormSection"
import { PageLoader } from "@/components/PageLoader"
import { QueryError, SetupNeeded } from "@/components/StatusView"
import { TopBarActions } from "@/components/TopBarActions"
import { BackButton } from "@/components/TopBarButton"
import { Button } from "@/components/ui/button"
import { Card } from "@/components/ui/card"
import { Checkbox } from "@/components/ui/checkbox"
import { Form, FormControl, FormField, FormItem, FormLabel, FormMessage } from "@/components/ui/form"
import { Input } from "@/components/ui/input"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Textarea } from "@/components/ui/textarea"
import { cn } from "@/lib/utils"
import { fillable } from "@/pages/MoneyDocuments/lineForm"
import { useCreateCustomer, useSalesPersons, useTowns } from "./api"
import type { Customer, NewCustomer, SalesPerson, Town } from "./types"

const optionalText = (max: number) => z.string().trim().max(max)

const optionalMatch = (pattern: RegExp, message: string) =>
  z
    .string()
    .trim()
    .refine((value) => value === "" || pattern.test(value), message)

// "+94 77 123 4567", "94771234567" and "771234567" are all saved as 0771234567. A number abroad keeps its + and country code.
const formatPhone = (typed: string) => typed.replace(/[\s()-]/g, "").replace(/^(\+94|0094|94)?0?(?=[1-9]\d{8}$)/, "0")

const splitPhones = (value: string) => [...new Set(value.split(",").map(formatPhone).filter(Boolean))]

const isPhone = (phone: string) => /^0[1-9]\d{8}$/.test(phone) || /^\+(?!94)\d{7,15}$/.test(phone)

const hasSeaNumber = (value: string) => value.startsWith(SEA_PREFIX) && value.length > SEA_PREFIX.length

const townLabel = (town: Town) => `${town.name}, ${town.district}`

// Towns starting with what was typed, then the ones containing it.
function suggestTowns(towns: Town[], typed: string) {
  const search = typed.trim().toLowerCase()
  if (search.length < 2) return []
  const matches = towns.filter((town) => town.name.toLowerCase().includes(search))
  const startsWithSearch = (town: Town) => town.name.toLowerCase().startsWith(search)
  return [...matches.filter(startsWithSearch), ...matches.filter((town) => !startsWithSearch(town))].slice(0, 50)
}

// The town chosen from the suggestions, or the only one with the typed name.
function findTown(towns: Town[], typed: string) {
  const name = typed.trim().toLowerCase()
  const sameName = towns.filter((town) => town.name.toLowerCase() === name)
  return towns.find((town) => townLabel(town) === typed) ?? (sameName.length === 1 ? sameName[0] : undefined)
}

function fileProblem(file: File) {
  if (!FILE_TYPES.includes(file.type)) return "Choose a PDF, JPG or PNG file"
  if (file.size > MAX_FILE_MB * 1024 * 1024) return `Each file must be ${MAX_FILE_MB} MB or smaller`
  return null
}

function toFormValues(customer: Customer | undefined, defaultCountry: string): CustomerValues {
  return {
    code: customer?.code ?? "",
    type: customer?.type ?? "B2B",
    title: customer?.title ?? "",
    name: customer?.name ?? "",
    phones: customer?.phones.join(", ") ?? "",
    email: customer?.email ?? "",
    houseNumber: customer?.houseNumber ?? "",
    street: customer?.street ?? "",
    city: customer?.city ?? "",
    district: customer?.district ?? "",
    province: customer?.province ?? "",
    country: customer ? (customer.country ?? "") : defaultCountry,
    contactPerson: customer?.contactPerson ?? "",
    contactPhones: customer?.contactPhones.join(", ") ?? "",
    vatNumber: customer?.vatNumber ?? "",
    tinNumber: customer?.tinNumber ?? "",
    pvNumber: customer?.pvNumber ?? "",
    isNonRegistered: customer?.type === "B2B" && !customer.seaRegistrationNumber,
    seaRegistrationNumber: customer?.seaRegistrationNumber ?? SEA_PREFIX,
    seaCertificate: null,
    documents: (customer?.documents ?? []).map(({ id, fileName, type }) => ({ savedId: id, savedName: fileName, type, file: null })),
    salesPersonId: customer?.salesPerson?.id ?? "",
    birthdays: customer?.birthdays ?? [],
    notes: customer?.notes ?? "",
    isCommissioned: customer?.isCommissioned ?? false,
  }
}

function toNewCustomer(values: CustomerValues): NewCustomer {
  const isRegistered = values.type === "B2B" && !values.isNonRegistered
  return {
    code: values.code.toUpperCase(),
    type: values.type,
    title: values.type === "B2C" ? values.title || null : null,
    name: values.name,
    country: values.country || null,
    phones: splitPhones(values.phones),
    email: values.email || null,
    houseNumber: values.houseNumber || null,
    street: values.street || null,
    city: values.city || null,
    district: values.district || null,
    province: values.province || null,
    contactPerson: values.contactPerson || null,
    contactPhones: splitPhones(values.contactPhones),
    vatNumber: values.vatNumber || null,
    tinNumber: values.tinNumber || null,
    pvNumber: values.pvNumber || null,
    seaRegistrationNumber: isRegistered ? values.seaRegistrationNumber : null,
    seaRegistrationCertificate: isRegistered ? (values.seaCertificate ?? undefined) : null,
    documents: values.documents.map(({ savedId, type, file }) => ({ id: savedId, type, file: file ?? undefined })),
    salesPersonId: values.salesPersonId || null,
    birthdays: values.birthdays,
    notes: values.notes || null,
    isCommissioned: values.isCommissioned,
  }
}

function partsWithValues(values: CustomerValues) {
  return optionalPartNames.filter((part) => optionalParts[part].fields.some((field) => values[field].length > 0))
}

const SRI_LANKA = "LKA"
const SEA_PREFIX = "SLSEA/SBS/"
const FILE_TYPES = ["application/pdf", "image/jpeg", "image/png"]
const MAX_FILE_MB = 30
const MAX_DOCUMENTS = 12
const newDocument = { type: "", file: null }
const personTitles = ["Mr.", "Mrs.", "Ms.", "Ven.", "Hon.", "M/s.", "Dr.", "Eng."]

const birthdayRoles = [
  "Chairman",
  "Director",
  "CEO",
  "MD",
  "COO",
  "CFO",
  "GM",
  "Sales Manager",
  "Procurement Manager",
  "Engineer",
  "Sales Executive",
  "Sales Coordinator",
  "Accountant",
]

const documentTypes = [
  "Business Registration",
  "ID / Passport",
  "VAT Certificates",
  "Approved Credit Application",
  "Client Photo / Company Logo",
  "SLSEA Authorization Letter",
  "NON-SLSEA Client Purchase Letter",
  "Others",
]

const provinceOfDistrict: Record<string, string> = {
  Ampara: "Eastern",
  Anuradhapura: "North Central",
  Badulla: "Uva",
  Batticaloa: "Eastern",
  Colombo: "Western",
  Galle: "Southern",
  Gampaha: "Western",
  Hambantota: "Southern",
  Jaffna: "Northern",
  Kalutara: "Western",
  Kandy: "Central",
  Kegalle: "Sabaragamuwa",
  Kilinochchi: "Northern",
  Kurunegala: "North Western",
  Mannar: "Northern",
  Matale: "Central",
  Matara: "Southern",
  Monaragala: "Uva",
  Mullaitivu: "Northern",
  "Nuwara Eliya": "Central",
  Polonnaruwa: "North Central",
  Puttalam: "North Western",
  Ratnapura: "Sabaragamuwa",
  Trincomalee: "Eastern",
  Vavuniya: "Northern",
}

const districts = Object.keys(provinceOfDistrict)

const phoneList = z.string().refine((value) => splitPhones(value).length <= 10, "Up to 10 phone numbers")

const valuesSchema = z.object({
  code: z.string().trim().min(1, "Code is required").max(64),
  type: z.enum(["B2B", "B2C"]),
  title: optionalText(20),
  name: z.string().trim().min(1, "Name is required").max(200),
  phones: phoneList,
  email: optionalMatch(z.regexes.email, "Enter a valid email"),
  houseNumber: optionalText(50),
  street: optionalText(200),
  city: optionalText(100),
  district: optionalText(100),
  province: optionalText(100),
  country: z.string(),
  contactPerson: optionalText(200),
  contactPhones: phoneList,
  vatNumber: optionalMatch(/^\d{9}-\d{4}$/, "Enter a VAT number like 109860522-7000"),
  tinNumber: optionalMatch(/^\d{9}$/, "Enter a TIN number like 109860522"),
  pvNumber: optionalMatch(/^PV-\d+$/, "Enter a PV number like PV-00300617"),
  isNonRegistered: z.boolean(),
  seaRegistrationNumber: optionalText(100),
  seaCertificate: z.instanceof(File).nullable(),
  documents: z
    .array(
      z
        .object({
          savedId: z.string().optional(),
          savedName: z.string().optional(),
          type: z.string().min(1, "Choose the type"),
          file: z.instanceof(File).nullable(),
        })
        .refine((document) => document.savedId || document.file, { path: ["file"], message: "Choose the file" }),
    )
    .max(MAX_DOCUMENTS, `Up to ${MAX_DOCUMENTS} documents`),
  salesPersonId: z.string(),
  birthdays: z
    .array(
      z.object({
        role: z.string().min(1, "Choose the role"),
        name: z.string().trim().min(1, "Enter the name").max(200),
        date: z.string().min(1, "Choose the date"),
      }),
    )
    .max(20, "Up to 20 birthdays"),
  notes: optionalText(2000),
  isCommissioned: z.boolean(),
})

// What a customer must have. An imported customer that never had one of them can still be edited and saved without it,
// but nothing already filled in can be emptied.
const customerSchema = (saved: Customer | undefined) =>
  valuesSchema.superRefine((values, context) => {
    const mustHave = (field: keyof CustomerValues, filled: boolean, savedValue: unknown, message: string) => {
      if (!filled && (!saved || savedValue)) context.addIssue({ code: "custom", path: [field], message })
    }
    const savedPhones = [...(saved?.phones ?? []), ...(saved?.contactPhones ?? [])].map(formatPhone)
    for (const field of ["phones", "contactPhones"] as const) {
      // An imported number in another form may stay until someone corrects it.
      if (!splitPhones(values[field]).every((phone) => isPhone(phone) || savedPhones.includes(phone))) {
        context.addIssue({ code: "custom", path: [field], message: "Enter 10-digit numbers like 0712345678, separated by commas. Start a number abroad with +" })
      }
    }
    mustHave("phones", splitPhones(values.phones).length > 0, saved?.phones.length, "Enter at least one phone number")
    mustHave("city", values.city !== "", saved?.city, "City is required")
    mustHave("salesPersonId", values.salesPersonId !== "", saved?.salesPerson, "Choose the sales person")
    if (values.country === SRI_LANKA) mustHave("district", values.district !== "", saved?.district, "Choose the district")
    if (values.type === "B2C") {
      mustHave("title", values.title !== "", saved?.type !== "B2C" || saved.title, "Choose the title")
    } else if (!values.isNonRegistered) {
      const isUnchanged = values.seaRegistrationNumber === saved?.seaRegistrationNumber
      mustHave("seaRegistrationNumber", isUnchanged || hasSeaNumber(values.seaRegistrationNumber), true, `Enter the number after ${SEA_PREFIX}, or tick Non-Registered`)
      mustHave("seaCertificate", values.seaCertificate !== null, false, "Choose the certificate")
    }
  })

const optionalParts = {
  contactPerson: { label: "Contact person", fields: ["contactPerson", "contactPhones"] },
  tax: { label: "Tax numbers", fields: ["vatNumber", "tinNumber", "pvNumber"] },
  birthdays: { label: "Birthdays", fields: ["birthdays"] },
  documents: { label: "Documents", fields: ["documents"] },
  notes: { label: "Notes", fields: ["notes"] },
} satisfies Record<string, { label: string; fields: (TextFieldName | ListName)[] }>

// A select can't hold an empty value, so "nothing chosen" has its own.
const NONE = "none"
const optionalPartNames = Object.keys(optionalParts) as OptionalPart[]
const blueBackCardClass =
  "absolute inset-x-0 top-0 h-14 rounded-2xl bg-linear-to-r from-primary/90 via-primary/60 to-primary/30 shadow-md shadow-primary/20"
const glassCardClass =
  "relative gap-0 overflow-hidden border-white/60 bg-card/75 py-0 shadow-2xl shadow-primary/15 inset-shadow-sm inset-shadow-white/70 backdrop-blur-xl dark:border-white/10 dark:bg-card/70 dark:shadow-black/40 dark:inset-shadow-white/10"

type CustomerValues = z.infer<typeof valuesSchema>
type ListName = "birthdays" | "documents"
type TextFieldName = Exclude<
  keyof CustomerValues,
  "type" | "country" | "salesPersonId" | "isNonRegistered" | "seaCertificate" | "isCommissioned" | ListName
>
type ChoiceFieldName = "title" | "district" | `birthdays.${number}.role` | `documents.${number}.type`
type OptionalPart = keyof typeof optionalParts

interface CustomerFormProps {
  title: string
  submitLabel: string
  back: { to: string; label: string }
  pending: boolean
  customer?: Customer
  onSubmit: (customer: NewCustomer) => void
}

interface PartProps {
  title: string
  divided?: boolean
  onRemove?: () => void
  children: ReactNode
}

interface TextFieldProps {
  name: TextFieldName
  label: string
  placeholder: string
  required?: boolean
  readOnly?: boolean
  keyboard?: "tel" | "email"
}

interface ChoiceFieldProps {
  name: ChoiceFieldName
  label: string
  placeholder: string
  choices: string[]
  required?: boolean
  onChoose?: (choice: string) => void
}

interface FilePickerProps extends Omit<ComponentProps<typeof Button>, "onClick"> {
  file: File | null
  savedName: string | undefined
  onPick: (file: File) => void
}

interface BirthdayFieldProps {
  index: number
  name: "name" | "date"
  label: string
  placeholder?: string
}

export function CreateCustomerPage() {
  const navigate = useNavigate()
  const createCustomer = useCreateCustomer()
  const salesPersons = useSalesPersons()
  // The form starts with the company's country, so it opens once the settings are in.
  const settings = useSettings()

  const createAndOpenCustomer = (customer: NewCustomer) =>
    createCustomer.mutate(customer, {
      onSuccess: (created) => navigate(`/customers/${created.id}`, { replace: true }),
    })

  return (
    <>
      {!(salesPersons.isSuccess && salesPersons.data.length > 0 && !settings.isPending) && (
        <TopBarActions>
          <BackButton to="/customers" label="Customers" />
        </TopBarActions>
      )}
      {salesPersons.isPending || settings.isPending ? (
        <PageLoader />
      ) : salesPersons.isError ? (
        <QueryError error={salesPersons.error} />
      ) : salesPersons.data.length === 0 ? (
        <SetupNeeded blocks="create a customer" list="Sales person on customers" />
      ) : (
        <CustomerForm
          title="New customer"
          submitLabel="Create customer"
          back={{ to: "/customers", label: "Customers" }}
          pending={createCustomer.isPending}
          onSubmit={createAndOpenCustomer}
        />
      )}
    </>
  )
}

export function CustomerForm({ title, submitLabel, back, pending, customer, onSubmit }: CustomerFormProps) {
  const isEditing = customer !== undefined
  const { data: settings } = useSettings()
  const form = useForm<CustomerValues>({
    resolver: zodResolver(customerSchema(customer)),
    defaultValues: toFormValues(customer, settings?.country ?? ""),
  })
  const isBusiness = useWatch({ control: form.control, name: "type" }) === "B2B"
  const [shownParts, setShownParts] = useState(() => new Set(partsWithValues(form.getValues())))

  // A contact person is for a business; one already saved on a person still shows.
  const hiddenParts = optionalPartNames.filter((part) => !shownParts.has(part) && (isBusiness || part !== "contactPerson"))

  const hasSavedDocuments = Boolean(customer?.documents?.length)

  const saveLabel = pending ? "Saving…" : submitLabel

  const cannotSave = pending || (isEditing && !form.formState.isDirty)

  const showPart = (part: OptionalPart) => {
    if (part === "documents") form.setValue("documents", [newDocument], { shouldDirty: true })
    setShownParts((parts) => new Set(parts).add(part))
  }

  const removePart = (part: OptionalPart) => {
    setShownParts((parts) => new Set([...parts].filter((shown) => shown !== part)))
    optionalParts[part].fields.forEach((field) => form.setValue(field, field === "birthdays" || field === "documents" ? [] : "", { shouldDirty: true }))
  }

  const saveCustomer = (values: CustomerValues) => onSubmit(toNewCustomer(values))

  return (
    <Form {...form}>
      <TopBarActions>
        <BackButton to={back.to} label={back.label} />
      </TopBarActions>
      <form id="customer-form" onSubmit={form.handleSubmit(saveCustomer)} className="mx-auto max-w-4xl space-y-5">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <h1 className="text-2xl font-semibold tracking-tight">{title}</h1>
          <CommissionField />
        </div>
        <div className="relative pt-3">
          <div aria-hidden className={blueBackCardClass} />
          <Card className={glassCardClass}>
            <div className="pointer-events-none absolute inset-x-0 top-0 h-px bg-linear-to-r from-transparent via-primary/60 to-transparent" />
            <div className="relative flex flex-col gap-7 p-5 text-sm sm:p-8">
              <div className="grid gap-x-10 gap-y-7 md:grid-cols-2">
                <Part title="Customer">
                  <CustomerTypeField />
                  <PersonTitleField />
                  <TextField name="name" label="Name" placeholder="Acme Solar (Pvt) Ltd" required />
                  <TextField name="code" label="Code" placeholder="CUS-ACME" required />
                </Part>
                <Part title="Contact">
                  <TextField
                    name="phones"
                    label="Phones"
                    placeholder="0771234567, 0112345678"
                    keyboard="tel"
                    required
                  />
                  <TextField name="email" label="Email" placeholder="name@company.lk" keyboard="email" />
                  <SalesPersonField current={customer?.salesPerson ?? null} />
                </Part>
              </div>
              {isBusiness && (
                <Part title="SLSEA registration" divided>
                  <RegistrationFields customer={customer} />
                </Part>
              )}
              <Part title="Address" divided>
                <div className="grid gap-3 sm:grid-cols-3">
                  <TextField name="houseNumber" label="House no." placeholder="42/1" />
                  <TextField name="street" label="Street" placeholder="Galle Road" />
                  <CountryField />
                  <TownField />
                  <DistrictFields />
                </div>
              </Part>
              {shownParts.has("contactPerson") && (
                <Part title="Contact person" divided onRemove={() => removePart("contactPerson")}>
                  <div className="grid gap-3 sm:grid-cols-2">
                    <TextField name="contactPerson" label="Name" placeholder="Nimal Perera" />
                    <TextField name="contactPhones" label="Phones" placeholder="0771234567" keyboard="tel" />
                  </div>
                </Part>
              )}
              {shownParts.has("tax") && (
                <Part title="Tax numbers" divided onRemove={() => removePart("tax")}>
                  <div className="grid gap-3 sm:grid-cols-2">
                    <TextField name="vatNumber" label="VAT" placeholder="109860522-7000" />
                    <TextField name="tinNumber" label="TIN" placeholder="109860522" />
                    <PvNumberField />
                  </div>
                </Part>
              )}
              {shownParts.has("birthdays") && (
                <Part title="Birthdays" divided onRemove={() => removePart("birthdays")}>
                  <BirthdayFields />
                </Part>
              )}
              {shownParts.has("documents") && (
                <Part title="Documents" divided onRemove={hasSavedDocuments ? undefined : () => removePart("documents")}>
                  <DocumentFields onRemoveLast={() => removePart("documents")} />
                </Part>
              )}
              {shownParts.has("notes") && (
                <Part title="Notes" divided onRemove={() => removePart("notes")}>
                  <NotesField />
                </Part>
              )}
              {hiddenParts.length > 0 && (
                <div className="flex flex-wrap items-center gap-2 border-t pt-5">
                  <span className="mr-1 text-muted-foreground">Add more:</span>
                  {hiddenParts.map((part) => (
                    <Button
                      key={part}
                      type="button"
                      variant="outline"
                      size="sm"
                      className="rounded-full border-dashed"
                      onClick={() => showPart(part)}
                    >
                      <PlusIcon />
                      {optionalParts[part].label}
                    </Button>
                  ))}
                </div>
              )}
            </div>
          </Card>
        </div>
        <div className="flex justify-end">
          <Button type="submit" variant="strong" className="h-10 px-4" disabled={cannotSave}>
            <SaveIcon />
            {saveLabel}
          </Button>
        </div>
      </form>
    </Form>
  )
}

function Part({ title, divided, onRemove, children }: PartProps) {
  return (
    <section className={cn("space-y-3", divided && "border-t pt-6")}>
      <div className="flex h-7 items-center justify-between">
        <h2 className="text-xs text-muted-foreground">{title}</h2>
        {onRemove && (
          <Button
            type="button"
            variant="ghost"
            size="sm"
            className="h-7 px-2 text-xs text-muted-foreground"
            aria-label={`Remove ${title}`}
            onClick={onRemove}
          >
            Remove
          </Button>
        )}
      </div>
      {children}
    </section>
  )
}

function TextField({ name, label, placeholder, required, readOnly, keyboard }: TextFieldProps) {
  const { control } = useFormContext<CustomerValues>()

  return (
    <FormField
      control={control}
      name={name}
      render={({ field }) => (
        <FormItem>
          <FieldLabel label={label} required={required} />
          <FormControl>
            <Input
              className={cn(readOnly ? "bg-muted/50" : fillable)}
              placeholder={placeholder}
              readOnly={readOnly}
              inputMode={keyboard}
              type={keyboard === "email" ? "email" : "text"}
              {...field}
            />
          </FormControl>
          <FormMessage />
        </FormItem>
      )}
    />
  )
}

// A saved choice that isn't offered any more (an imported customer's) stays until another is chosen.
function ChoiceField({ name, label, placeholder, choices, required, onChoose }: ChoiceFieldProps) {
  const { control } = useFormContext<CustomerValues>()

  return (
    <FormField
      control={control}
      name={name}
      render={({ field }) => (
        <FormItem>
          <FieldLabel label={label} required={required} />
          <Select
            value={field.value}
            onValueChange={(choice) => {
              field.onChange(choice)
              onChoose?.(choice)
            }}
          >
            <FormControl>
              <SelectTrigger className={cn(fillable, "w-full")}>
                <SelectValue placeholder={placeholder} />
              </SelectTrigger>
            </FormControl>
            <SelectContent>
              {(field.value && !choices.includes(field.value) ? [field.value, ...choices] : choices).map((choice) => (
                <SelectItem key={choice} value={choice}>
                  {choice}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <FormMessage />
        </FormItem>
      )}
    />
  )
}

function PersonTitleField() {
  const isPerson = useWatch<CustomerValues, "type">({ name: "type" }) === "B2C"

  if (!isPerson) return null

  return <ChoiceField name="title" label="Title" placeholder="Choose a title" choices={personTitles} required />
}

// A PV number is a company's; one already saved on a person still shows.
function PvNumberField() {
  const [type, pvNumber] = useWatch<CustomerValues, ["type", "pvNumber"]>({ name: ["type", "pvNumber"] })

  if (type !== "B2B" && pvNumber === "") return null

  return <TextField name="pvNumber" label="PV" placeholder="PV-00300617" />
}

function CustomerTypeField() {
  const { control, setValue } = useFormContext<CustomerValues>()

  const changeType = (type: CustomerValues["type"], onChange: (type: CustomerValues["type"]) => void) => {
    onChange(type)
    if (type === "B2B") setValue("title", "", { shouldDirty: true })
  }

  return (
    <FormField
      control={control}
      name="type"
      render={({ field }) => (
        <FormItem>
          <FieldLabel label="Type" required />
          <Select
            value={field.value}
            onValueChange={(type: CustomerValues["type"]) => changeType(type, field.onChange)}
          >
            <FormControl>
              <SelectTrigger className={cn(fillable, "w-full")}>
                <SelectValue />
              </SelectTrigger>
            </FormControl>
            <SelectContent>
              <SelectItem value="B2B">B2B</SelectItem>
              <SelectItem value="B2C">B2C</SelectItem>
            </SelectContent>
          </Select>
          <FormMessage />
        </FormItem>
      )}
    />
  )
}

function CountryField() {
  const { control, getValues, setValue, clearErrors } = useFormContext<CustomerValues>()

  // The city and district belong to the country chosen before. With none chosen before, they are kept.
  const changeCountry = (country: string, onChange: (country: string) => void) => {
    const addressParts = getValues("country") ? (["city", "district", "province"] as const) : []
    addressParts.forEach((part) => setValue(part, "", { shouldDirty: true }))
    clearErrors(["city", "district"])
    onChange(country)
  }

  return (
    <FormField
      control={control}
      name="country"
      render={({ field }) => (
        <FormItem>
          <FieldLabel label="Country" />
          <Select value={field.value || NONE} onValueChange={(code) => changeCountry(code === NONE ? "" : code, field.onChange)}>
            <FormControl>
              <SelectTrigger className={cn(fillable, "w-full")}>
                <SelectValue />
              </SelectTrigger>
            </FormControl>
            <SelectContent>
              <SelectItem value={NONE}>Not known</SelectItem>
              {Object.entries(COUNTRIES).map(([code, name]) => (
                <SelectItem key={code} value={code}>
                  {name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <FormMessage />
        </FormItem>
      )}
    />
  )
}

// In Sri Lanka, towns are suggested while typing. One that isn't suggested can be typed, and its district chosen.
function TownField() {
  const { control, setValue, formState } = useFormContext<CustomerValues>()
  const [country, city] = useWatch<CustomerValues, ["country", "city"]>({ name: ["country", "city"] })
  const [isTyping, setIsTyping] = useState(false)
  const suggestionsId = useId()
  const isSriLanka = country === SRI_LANKA
  const { data: towns = [] } = useTowns(isSriLanka && isTyping)

  const suggestions = useMemo(() => (isSriLanka ? suggestTowns(towns, city) : []), [isSriLanka, towns, city])

  const changeTown = (typed: string, onChange: (city: string) => void) => {
    if (!isSriLanka) return onChange(typed)
    const town = findTown(towns, typed)
    const isSuggestion = town !== undefined && townLabel(town) === typed
    onChange(isSuggestion ? town.name : typed)
    setValue("district", town?.district ?? "", { shouldDirty: true, shouldValidate: formState.isSubmitted })
    setValue("province", town ? provinceOfDistrict[town.district] : "", { shouldDirty: true })
  }

  return (
    <FormField
      control={control}
      name="city"
      render={({ field }) => (
        <FormItem>
          <FieldLabel label="City / Town" required />
          <FormControl>
            <Input
              className={fillable}
              placeholder={isSriLanka ? "Type to search, e.g. Nugegoda" : "Male"}
              autoComplete="off"
              list={suggestionsId}
              {...field}
              onFocus={() => setIsTyping(true)}
              onChange={(event) => changeTown(event.target.value, field.onChange)}
            />
          </FormControl>
          <datalist id={suggestionsId}>
            {suggestions.map((town) => (
              <option key={townLabel(town)} value={townLabel(town)} />
            ))}
          </datalist>
          <FormMessage />
        </FormItem>
      )}
    />
  )
}

function DistrictFields() {
  const { setValue } = useFormContext<CustomerValues>()
  const isSriLanka = useWatch<CustomerValues, "country">({ name: "country" }) === SRI_LANKA

  if (!isSriLanka) {
    return (
      <>
        <TextField name="district" label="District" placeholder="District or county" />
        <TextField name="province" label="Province" placeholder="Province or state" />
      </>
    )
  }

  return (
    <>
      <ChoiceField
        name="district"
        label="District"
        placeholder="Filled from the town"
        choices={districts}
        required
        onChoose={(district) => setValue("province", provinceOfDistrict[district] ?? "", { shouldDirty: true })}
      />
      <TextField name="province" label="Province" placeholder="Filled from the district" readOnly />
    </>
  )
}

function RegistrationFields({ customer }: { customer: Customer | undefined }) {
  const { control } = useFormContext<CustomerValues>()
  const isNonRegistered = useWatch<CustomerValues, "isNonRegistered">({ name: "isNonRegistered" })

  return (
    <div className="space-y-3">
      <FormField
        control={control}
        name="isNonRegistered"
        render={({ field }) => (
          <FormItem className="flex items-center gap-2.5">
            <FormControl>
              <Checkbox checked={field.value} onCheckedChange={(checked) => field.onChange(checked === true)} />
            </FormControl>
            <FormLabel>Non-Registered</FormLabel>
          </FormItem>
        )}
      />
      {isNonRegistered && customer?.seaRegistrationNumber && (
        <p className="text-chart-3">
          Saving removes the SLSEA number {customer.seaRegistrationNumber}
          {customer.seaRegistrationCertificate && " and its certificate"} from this customer.
        </p>
      )}
      {!isNonRegistered && (
        <div className="grid gap-3 sm:grid-cols-2">
          <TextField name="seaRegistrationNumber" label="SLSEA number" placeholder="SLSEA/SBS/00309" required />
          <FormField
            control={control}
            name="seaCertificate"
            render={({ field }) => (
              <FormItem>
                <FieldLabel label="SLSEA certificate" required={!customer} />
                <FormControl>
                  <FilePicker
                    file={field.value}
                    savedName={customer?.seaRegistrationCertificate?.fileName}
                    onPick={field.onChange}
                  />
                </FormControl>
                <FormMessage />
              </FormItem>
            )}
          />
        </div>
      )}
    </div>
  )
}

function SalesPersonField({ current }: { current: SalesPerson | null }) {
  const { control } = useFormContext<CustomerValues>()
  const { data: offered = [] } = useSalesPersons()

  // Someone who left the list stays on their customers until another is chosen.
  const salesPersons = current && !offered.some((person) => person.id === current.id) ? [current, ...offered] : offered

  return (
    <FormField
      control={control}
      name="salesPersonId"
      render={({ field }) => (
        <FormItem>
          <FieldLabel label="Sales person" required />
          <Select value={field.value} onValueChange={field.onChange}>
            <FormControl>
              <SelectTrigger className={cn(fillable, "w-full")}>
                <SelectValue placeholder="Choose a sales person" />
              </SelectTrigger>
            </FormControl>
            <SelectContent>
              {salesPersons.map((person) => (
                <SelectItem key={person.id} value={person.id}>
                  {person.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <FormMessage />
        </FormItem>
      )}
    />
  )
}

function BirthdayFields() {
  const { control } = useFormContext<CustomerValues>()
  const { fields, append, remove } = useFieldArray({ control, name: "birthdays" })

  return (
    <div className="space-y-3">
      {fields.map((birthday, index) => (
        <div key={birthday.id} className="grid items-start gap-3 sm:grid-cols-[1fr_1.4fr_1fr_auto]">
          <ChoiceField name={`birthdays.${index}.role`} label="Role" placeholder="Choose a role" choices={birthdayRoles} required />
          <BirthdayField index={index} name="name" label="Name" placeholder="Nimal Perera" />
          <BirthdayField index={index} name="date" label="Birthday" />
          <Button
            type="button"
            variant="ghost"
            size="icon"
            className="text-muted-foreground sm:mt-6"
            aria-label="Remove this birthday"
            onClick={() => remove(index)}
          >
            <XIcon />
          </Button>
        </div>
      ))}
      <Button
        type="button"
        variant="outline"
        size="sm"
        className="rounded-full border-dashed"
        disabled={fields.length >= 20}
        onClick={() => append({ role: "", name: "", date: "" })}
      >
        <PlusIcon />
        Add a birthday
      </Button>
    </div>
  )
}

function BirthdayField({ index, name, label, placeholder }: BirthdayFieldProps) {
  const { control } = useFormContext<CustomerValues>()

  return (
    <FormField
      control={control}
      name={`birthdays.${index}.${name}`}
      render={({ field }) => (
        <FormItem>
          <FieldLabel label={label} required />
          <FormControl>
            <Input className={fillable} type={name === "date" ? "date" : "text"} placeholder={placeholder} {...field} />
          </FormControl>
          <FormMessage />
        </FormItem>
      )}
    />
  )
}

function DocumentFields({ onRemoveLast }: { onRemoveLast: () => void }) {
  const { control } = useFormContext<CustomerValues>()
  const { fields, append, remove } = useFieldArray({ control, name: "documents" })

  return (
    <div className="space-y-3">
      <p className="text-xs text-muted-foreground">
        PDF, JPG or PNG, up to {MAX_FILE_MB} MB each. Choose a file again to replace it.
      </p>
      {fields.map((document, index) => (
        <div key={document.id} className="grid items-start gap-3 sm:grid-cols-[1fr_1.4fr_auto]">
          <ChoiceField
            name={`documents.${index}.type`}
            label="Type"
            placeholder="Choose the document type"
            choices={documentTypes}
            required
          />
          <FormField
            control={control}
            name={`documents.${index}.file`}
            render={({ field }) => (
              <FormItem>
                <FieldLabel label="File" required />
                <FormControl>
                  <FilePicker file={field.value} savedName={document.savedName} onPick={field.onChange} />
                </FormControl>
                <FormMessage />
              </FormItem>
            )}
          />
          <Button
            type="button"
            variant="ghost"
            size="icon"
            className="text-muted-foreground sm:mt-6"
            aria-label="Remove this document"
            onClick={() => (fields.length === 1 ? onRemoveLast() : remove(index))}
          >
            <XIcon />
          </Button>
        </div>
      ))}
      <Button
        type="button"
        variant="outline"
        size="sm"
        className="rounded-full border-dashed"
        disabled={fields.length >= MAX_DOCUMENTS}
        onClick={() => append(newDocument)}
      >
        <PlusIcon />
        Add document
      </Button>
    </div>
  )
}

// The file is only chosen here: it is uploaded when the customer is saved.
function FilePicker({ file, savedName, onPick, ...buttonProps }: FilePickerProps) {
  const fileInput = useRef<HTMLInputElement>(null)

  const fileName = file?.name ?? savedName

  const pickFile = (event: ChangeEvent<HTMLInputElement>) => {
    const picked = event.target.files?.[0]
    // Emptied, so choosing the same file again is noticed.
    event.target.value = ""
    if (!picked) return
    const problem = fileProblem(picked)
    if (problem) toast.error(problem)
    else onPick(picked)
  }

  return (
    <>
      <input ref={fileInput} type="file" accept={FILE_TYPES.join(",")} className="hidden" onChange={pickFile} />
      <Button
        type="button"
        variant="outline"
        className={cn(fillable, "w-full min-w-0 justify-start font-normal", !fileName && "text-muted-foreground")}
        {...buttonProps}
        onClick={() => fileInput.current?.click()}
      >
        {fileName ? <PaperclipIcon /> : <UploadIcon />}
        <span className="truncate">{fileName ?? "Choose a PDF, JPG or PNG"}</span>
      </Button>
    </>
  )
}

function NotesField() {
  const { control } = useFormContext<CustomerValues>()

  return (
    <FormField
      control={control}
      name="notes"
      render={({ field }) => (
        <FormItem>
          <FormControl>
            <Textarea
              className={fillable}
              rows={3}
              placeholder="Only the team sees these"
              aria-label="Notes"
              {...field}
            />
          </FormControl>
          <FormMessage />
        </FormItem>
      )}
    />
  )
}

function CommissionField() {
  const { control } = useFormContext<CustomerValues>()

  return (
    <FormField
      control={control}
      name="isCommissioned"
      render={({ field }) => (
        <FormItem>
          <div className="flex items-center gap-2.5 rounded-xl border bg-card px-3 py-2.5 shadow-xs">
            <FormControl>
              <Checkbox checked={field.value} onCheckedChange={(checked) => field.onChange(checked === true)} />
            </FormControl>
            <FormLabel className="font-medium">Commissioned</FormLabel>
          </div>
        </FormItem>
      )}
    />
  )
}

function FieldLabel({ label, required }: { label: string; required?: boolean }) {
  return (
    <FormLabel className="text-xs font-normal text-muted-foreground">
      {label}
      {required && <RequiredMark />}
    </FormLabel>
  )
}
