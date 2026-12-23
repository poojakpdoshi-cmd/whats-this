import * as React from 'react'
import { cn } from '@/lib/utils'

export interface ButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: 'default' | 'outline'
}

const Button = React.forwardRef<HTMLButtonElement, ButtonProps>(
  ({ className, variant = 'default', ...props }, ref) => (
    <button ref={ref} className={cn('rounded-md px-4 py-2 text-sm', variant === 'outline' && 'border', className)} {...props} />
  ),
)
Button.displayName = 'Button'

export { Button }
