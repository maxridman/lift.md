"use client";
/*
 * Thin react-hook-form bindings: <Form> provides the form, <FormField> renders
 * a Field with the translated error for `name`.
 */
import { useTranslations } from "next-intl";
import type { ReactNode } from "react";
import {
  Controller,
  FormProvider,
  useFormContext,
  type ControllerRenderProps,
  type FieldPath,
  type FieldValues,
  type SubmitHandler,
  type UseFormReturn,
} from "react-hook-form";
import { Field, type FieldControlProps } from "../primitives/field";
import { decodeMessage } from "./zod-messages";

export function Form<T extends FieldValues, TOut extends FieldValues = T>({
  form,
  onSubmit,
  children,
  className,
  id,
}: {
  form: UseFormReturn<T, unknown, TOut>;
  onSubmit: SubmitHandler<TOut>;
  children: ReactNode;
  className?: string;
  id?: string;
}) {
  return (
    <FormProvider {...form}>
      <form id={id} noValidate onSubmit={form.handleSubmit(onSubmit)} className={className}>
        {children}
      </form>
    </FormProvider>
  );
}

export function useFieldError(message: string | undefined): string | undefined {
  const t = useTranslations();
  const decoded = decodeMessage(message);
  if (!decoded) return undefined;
  if ("text" in decoded) return decoded.text;
  return t.has(decoded.key) ? t(decoded.key, decoded.values) : decoded.key;
}

export interface FormFieldProps<T extends FieldValues, N extends FieldPath<T>> {
  name: N;
  label: ReactNode;
  hint?: ReactNode;
  required?: boolean;
  /** Required only together with another field: no "(optional)" mark, and the schema says when. */
  conditional?: boolean;
  className?: string;
  guideId?: string;
  render: (
    field: ControllerRenderProps<T, N> & FieldControlProps & { invalid: boolean },
  ) => ReactNode;
}

export function FormField<T extends FieldValues, N extends FieldPath<T>>({
  name,
  label,
  hint,
  required,
  conditional,
  className,
  guideId,
  render,
}: FormFieldProps<T, N>) {
  const { control } = useFormContext<T>();
  const tUi = useTranslations("ui");
  return (
    <Controller
      control={control}
      name={name}
      render={({ field, fieldState }) => (
        <FormFieldInner
          message={fieldState.error?.message}
          label={label}
          hint={hint}
          required={required}
          optionalLabel={conditional ? undefined : tUi("optional")}
          className={className}
          guideId={guideId}
        >
          {(controlProps) => render({ ...field, ...controlProps, invalid: !!fieldState.error })}
        </FormFieldInner>
      )}
    />
  );
}

function FormFieldInner({
  message,
  children,
  ...rest
}: {
  message: string | undefined;
  label: ReactNode;
  hint?: ReactNode;
  required?: boolean;
  optionalLabel: ReactNode;
  className?: string;
  guideId?: string;
  children: (p: FieldControlProps) => ReactNode;
}) {
  const error = useFieldError(message);
  return (
    <Field error={error} {...rest}>
      {children}
    </Field>
  );
}
