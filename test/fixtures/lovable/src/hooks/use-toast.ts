// Like the toast hook shadcn/ui and Lovable apps ship with.
type Toast = { title: string; description?: string }
const listeners: ((t: Toast) => void)[] = []
function toast(t: Toast) {
  listeners.forEach((l) => l(t))
}
function useToast() {
  return { toast }
}
export { useToast, toast }
