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

export {};
