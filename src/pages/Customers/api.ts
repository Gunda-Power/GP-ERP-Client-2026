import { queryOptions, useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { toast } from "sonner"
import { loadSavedList } from "@/app/browserStore"
import { mergeRows } from "@/app/liveList"
import { apiUrl, http } from "@/lib/http"
import { pick } from "@/lib/utils"
import {
  customerRowFields,
  type Customer,
  type CustomerRow,
  type CustomerUpdate,
  type NewCustomer,
  type SalesPerson,
  type Town,
} from "./types"

// Every active customer as a list row, so the grid can search, sort and page them in the browser. The copy saved in the
// browser plus what changed since, or every row in one request (app/browserStore.ts).
export function fetchCustomers(): Promise<CustomerRow[]> {
  return loadSavedList<CustomerRow>("customers", "/customers/sync", customerRowFields)
}

export async function fetchCustomer(id: string): Promise<Customer> {
  const { data } = await http.get<Customer>(`/customers/${id}`)
  return data
}

export async function fetchSalesPersons(): Promise<SalesPerson[]> {
  const { data } = await http.get<SalesPerson[]>("/customers/sales-persons")
  return data
}

// Downloaded only when asked for: the list is large, and only the city suggestions use it.
export async function fetchTowns(): Promise<Town[]> {
  const { default: townsByDistrict } = await import("./sriLankaPlaces.json")
  return Object.entries(townsByDistrict).flatMap(([district, names]) => names.map((name) => ({ name, district })))
}

// The server checks the permission and sends the browser on to a short-lived link, so the address itself is no secret.
export const customerFileUrl = (customerId: string, fileId: string) => apiUrl(`/customers/${customerId}/files/${fileId}`)

// PUTs the file straight to private storage. The customer is then saved with its key.
async function uploadCustomerFile(file: File) {
  const { data } = await http.post<{ uploadUrl: string; key: string }>("/customers/file-upload-url", {
    contentType: file.type,
    size: file.size,
  })
  const response = await fetch(data.uploadUrl, { method: "PUT", headers: { "Content-Type": file.type }, body: file }).catch(() => null)
  if (!response?.ok) throw new Error(`${file.name} could not be uploaded. Please try again`)
  return { key: data.key, fileName: file.name }
}

// What the server saves: every new file uploaded and replaced by its key. A failed upload stops the save, so a customer
// is never saved without a file the user chose.
async function withUploadedFiles({ seaRegistrationCertificate, documents, ...details }: Partial<NewCustomer>) {
  const [certificate, savedDocuments] = await Promise.all([
    seaRegistrationCertificate ? uploadCustomerFile(seaRegistrationCertificate) : seaRegistrationCertificate,
    documents &&
      Promise.all(documents.map(async ({ file, ...document }) => (file ? { ...document, file: await uploadCustomerFile(file) } : document))),
  ])
  return { ...details, seaRegistrationCertificate: certificate, documents: savedDocuments }
}

export async function createCustomer(newCustomer: NewCustomer): Promise<Customer> {
  const { data } = await http.post<Customer>("/customers", await withUploadedFiles(newCustomer))
  return data
}

export async function updateCustomer({ id, ...changes }: CustomerUpdate): Promise<Customer> {
  const { data } = await http.patch<Customer>(`/customers/${id}`, await withUploadedFiles(changes))
  return data
}

// Soft delete: the server sets isDeleted = true. `updateCustomer({ id, isDeleted: false })` restores it.
export async function deleteCustomer(id: string): Promise<void> {
  await http.delete(`/customers/${id}`)
}

// The rows of the customers a live event named (at most 100), deleted ones included. Not cached by the server, so
// never older than the event.
export async function fetchCustomersByIds(ids: string[]): Promise<CustomerRow[]> {
  const { data } = await http.get<CustomerRow[]>("/customers/by-ids", { params: { ids: ids.join(",") } })
  return data
}

// A saved customer as the list holds it.
const listRow = (customer: Customer): CustomerRow => pick(customer, customerRowFields)

// Every customer that isn't deleted, loaded once per session, starting at sign-in (app/masterData.ts), and then kept
// up to date by the live stream (./live.ts), so it never goes stale.
export const customersQuery = queryOptions({
  queryKey: ["customers", "list"],
  queryFn: fetchCustomers,
  staleTime: Infinity,
  gcTime: Infinity,
})

export function useCustomers() {
  return useQuery(customersQuery)
}

export function useCustomer(id: string) {
  return useQuery({ queryKey: ["customers", "detail", id], queryFn: () => fetchCustomer(id) })
}

// The users the customer form's sales person can be.
export function useSalesPersons() {
  return useQuery({ queryKey: ["customers", "sales-persons"], queryFn: fetchSalesPersons, staleTime: 30 * 60_000, gcTime: 60 * 60_000 })
}

export function useTowns(enabled: boolean) {
  return useQuery({ queryKey: ["towns"], queryFn: fetchTowns, enabled, staleTime: Infinity, gcTime: Infinity })
}

export function useCreateCustomer() {
  const queryClient = useQueryClient()

  return useMutation({
    mutationFn: createCustomer,
    onSuccess: (customer) => {
      queryClient.setQueryData<CustomerRow[]>(["customers", "list"], (list) => list && mergeRows(list, [listRow(customer)]))
      void queryClient.invalidateQueries({ queryKey: ["customers", "detail"] })
      toast.success(`Created customer "${customer.name}"`)
    },
    onError: (error) => {
      toast.error(`Could not create customer: ${error.message}`)
    },
  })
}

export function useUpdateCustomer() {
  const queryClient = useQueryClient()

  return useMutation({
    mutationFn: updateCustomer,
    onSuccess: (customer) => {
      queryClient.setQueryData<CustomerRow[]>(["customers", "list"], (list) => list && mergeRows(list, [listRow(customer)]))
      void queryClient.invalidateQueries({ queryKey: ["customers", "detail"] })
      toast.success(`Saved customer "${customer.name}"`)
    },
    onError: (error) => {
      toast.error(`Could not save customer: ${error.message}`)
    },
  })
}

export function useDeleteCustomer() {
  const queryClient = useQueryClient()

  return useMutation({
    mutationFn: deleteCustomer,
    onSuccess: (_, id) => {
      queryClient.setQueryData<CustomerRow[]>(["customers", "list"], (list) => list?.filter((customer) => customer.id !== id))
      void queryClient.invalidateQueries({ queryKey: ["customers", "detail"] })
      toast.success("Deleted the customer")
    },
    onError: (error) => {
      toast.error(`Could not delete customer: ${error.message}`)
    },
  })
}
