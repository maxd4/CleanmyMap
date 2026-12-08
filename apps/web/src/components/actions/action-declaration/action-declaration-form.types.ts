import type { ActionBeforeDeclarationFormProps } from "./before/model";

export type ActionDeclarationFormProps = Pick<
  ActionBeforeDeclarationFormProps,
  | "actorNameOptions"
  | "defaultActorName"
  | "isAuthenticated"
  | "countryCode"
  | "userMetadata"
  | "linkedEventId"
  | "initialRecordType"
  | "initialActionId"
  | "signInHref"
  | "signUpHref"
> & {
  onActionPersisted?: (actionId: string) => void;
  /** Disables persistence, telemetry and submission for local QA. */
  qaPreview?: boolean;
};
