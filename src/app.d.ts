declare global {
  namespace App {
    interface Locals {
      ownerId: number | null;
      requestId: string;
      guest?: boolean;
    }
    interface Error {
      message: string;
      diagnosticId?: number;
    }
  }
}

// oxlint-disable-next-line unicorn/require-module-specifiers -- this export marks global App augmentation as a module.
export {};
