import { useEffect, useState } from "react";
import { api } from "./api";
import type { BookName } from "./complete";

/** Every book of the Bible, by its names in the Bibles that are here. Read again when
 *  `changed` changes (a Bible was added). */
export function useBooks(changed?: unknown): BookName[] {
  const [books, setBooks] = useState<BookName[]>([]);
  useEffect(() => {
    let gone = false;
    api.bookNames().then((b) => gone || setBooks(b)).catch(() => {});
    return () => void (gone = true);
  }, [changed]);
  return books;
}
