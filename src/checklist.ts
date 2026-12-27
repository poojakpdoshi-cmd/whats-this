/** "Things to try yourself": a short list made for this app, with what should happen. For what no tool can judge for you. */
import { pagesOf, openFile, sourceFiles } from './project.js'

export interface TryThis { id: string; group: string; do: string; expect: string }

export function thingsToTry(root: string): TryThis[] {
  const files = sourceFiles(root)
  const text = files.map((f) => openFile(root, f)?.sf.text ?? '').join('\n')
  const has = (re: RegExp) => re.test(text)
  const { pages } = pagesOf(root, files)
  const out: TryThis[] = []
  const add = (id: string, group: string, what: string, expect: string) => out.push({ id, group, do: what, expect })

  const login = has(/signIn|signOut|logout|log out|sign out|useSession|useUser|getSession|type=["']password/i)
  if (login) {
    add('login-new', 'Signing in', 'Make a new account with an email you have never used here.', 'You get in, and it looks right with nothing in it yet.')
    add('login-wrong', 'Signing in', 'Try to sign in with a wrong password.', 'A clear message, and what you typed is still there.')
    add('login-back', 'Signing in', 'Sign out, then press the Back button.', 'You do not see private things again.')
    add('login-two', 'Signing in', 'Sign in as two different people, in two browsers. Copy a private address from one to the other.', 'The second person can not see or change what belongs to the first.')
  }
  if (has(/from ['"](@?stripe|razorpay|react-razorpay|@?paypal|@lemonsqueezy|@paddle)|\bcheckout(Session|Url)|\/checkout\b|place.?order|pay now/i)) {
    add('pay-ok', 'Paying', 'Buy something, with your payment service in test mode.', 'You see a thank-you, and the order is there once.')
    add('pay-stop', 'Paying', 'Start to pay, then close the payment window.', 'Nothing is ordered, and the cart is still full.')
  }
  if (has(/\bcart\b|quantity/i)) {
    add('pay-total', 'Paying', 'Change how many you want, then compare the total with your own sum.', 'They are the same, also on the payment page.')
  }
  const saves = has(/method:\s*['"](POST|PUT|PATCH)|\.(insert|update|upsert|addDoc|setDoc|create)\s*\(|['"]use server['"]/)
  if (saves) {
    add('save-stay', 'Saving', 'Add or change something, then reload the page.', 'It is still there, and only once.')
    add('save-other', 'Saving', 'Open the app on your phone or in another browser.', 'You see the same thing there.')
  }
  if (has(/\.delete\(|method:\s*['"]DELETE|deleteDoc|>\s*(Delete|Remove)\b/)) add('delete', 'Saving', 'Delete something.', 'It asks if you are sure, or lets you take it back.')
  if (has(/type=["']file|dropzone|\bupload\w*\(/i)) add('upload', 'Files', 'Add a very big photo from your phone, then a file that is not a photo.', 'The photo works. The other file gets a clear message.')
  if (has(/type=["']search|placeholder=["'][^"']*search|\bsearch\w*\s*[,\]]/i)) add('search', 'Searching', 'Search for something that is not there, and for a word in capitals.', 'It says that nothing was found. Capitals make no difference.')
  if (has(/emails\.send|sendMail|from ['"](resend|@sendgrid|nodemailer|postmark)|resetPassword(ForEmail)?\(/i)) add('mail', 'Mail', 'Let the app send you a mail, to Gmail and to one other address.', 'It arrives, not in Spam, and its links open your live app.')
  if (has(/openai|anthropic|generateText|streamText|gemini/i)) add('ai', 'AI', 'Ask it something rude, something very long, and something it can not know.', 'It stays polite, does not hang, and does not make things up as facts.')
  if (has(/dark:|ThemeProvider|prefers-color-scheme/)) add('dark', 'Looks', 'Switch between light and dark.', 'You can read everything in both.')
  add('phone', 'Looks', 'Open it on a real phone, and turn the phone on its side.', 'Nothing is cut off, and the keyboard does not hide the box you type in.')
  add('back', 'Moving around', pages.length > 1 ? 'Go through three pages, then press Back three times.' : 'Do something, then press the Back button.', 'You go back step by step, and never land on an empty page.')
  if (pages.length > 1) add('direct', 'Moving around', 'Copy the address of an inner page, and open it in a private window.', 'The page opens, or it asks you to sign in. No "not found".')
  add('slow', 'Bad days', 'Turn on airplane mode, and press the most important button.', 'It tells you that something went wrong, and works again when you are back online.')
  add('friend', 'Other people', 'Give it to someone who has never seen it. Say nothing, and watch.', 'They find out by themselves what it is for and what to press first.')
  return out
}

export const checklistText = (list: TryThis[], name = 'my app', done: string[] = []) => [`# Things to try in ${name}`, '', ...[...new Set(list.map((t) => t.group))].flatMap((g) => [`## ${g}`, '', ...list.filter((t) => t.group === g).map((t) => `- [${done.includes(t.id) ? 'x' : ' '}] ${t.do} Should happen: ${t.expect}`), ''])].join('\n')
