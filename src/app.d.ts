declare global {
  namespace App {
    interface Locals {
      ownerId: number | null;
    }
    interface Error {
      message: string;
    }
  }
}

export {};
