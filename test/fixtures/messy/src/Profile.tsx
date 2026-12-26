export function Profile({ user }: { user: { name: string } }) {
  const first = user.name.split(' ')[0]
  return <p className="hello">Hello {first}</p>
}
