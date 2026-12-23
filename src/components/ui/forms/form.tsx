"use client";

import {
  Form as ScopedForm,
  FormControl,
  FormDescription,
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
  useFormField,
} from "../../../../packages/ui/src/forms/form";

/**
 * @deprecated Importing Form from '@abeta.dev/react-libs' or '@abeta.dev/react-libs/form' is deprecated. Migrate to '@abeta.dev/ui' or '@abeta.dev/ui/form'.
 */
const Form = ScopedForm;

export {
  useFormField,
  Form,
  FormItem,
  FormLabel,
  FormControl,
  FormDescription,
  FormMessage,
  FormField,
};
