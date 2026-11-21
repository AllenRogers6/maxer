declare global {
  namespace App {
    interface Locals {
      ownerId: number | null;
      requestId: string;
    }
    interface Error {
      message: string;
      diagnosticId?: number;
    }
  }
}

export {};
