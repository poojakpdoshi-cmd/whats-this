import * as React from 'react'
import { Slot } from '@radix-ui/react-slot'
import { cva, type VariantProps } from 'class-variance-authority'

const buttonVariants = cva('inline-flex items-center rounded-md px-4 py-2 text-sm font-medium', {
  variants: {
    variant: { default: 'bg-black text-white', outline: 'border border-gray-300' },
  },
  defaultVariants: { variant: 'default' },
})

export interface ButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement>, VariantProps<typeof buttonVariants> {
  asChild?: boolean
}

const Button = React.forwardRef<HTMLButtonElement, ButtonProps>(({ className, variant, asChild = false, ...props }, ref) => {
  const Comp = asChild ? Slot : 'button'
  return <Comp className={buttonVariants({ variant, className })} ref={ref} {...props} />
})
Button.displayName = 'Button'

export { Button, buttonVariants }
