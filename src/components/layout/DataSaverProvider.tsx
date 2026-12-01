"use client";

import { createContext, useContext, type ReactNode } from "react";

/**
 * Data Saver.
 *
 * When it is on, CONNEXA asks the storage service for smaller copies of
 * pictures, does not start videos on its own, and looks for new posts less
 * often. The choice is the reader's and it is stored on their account.
 */
const DataSaverContext = createContext(false);

export function DataSaverProvider({
  enabled,
  children,
}: {
  enabled: boolean;
  children: ReactNode;
}) {
  return (
    <DataSaverContext.Provider value={enabled}>
      {children}
    </DataSaverContext.Provider>
  );
}

/** Whether this reader has Data Saver switched on. */
export function useDataSaver() {
  return useContext(DataSaverContext);
}
