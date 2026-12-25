"use client";

import { BrandNames } from "./ui-translator";
import { createContext, useContext, type ReactNode } from "react";

export type Brand = {
  name: string;
  color: string;
  supportEmail: string | null;
  logoUrl: string | null;
};
type Value = { brand: Brand | null; ownHost: boolean };
const Context = createContext<Value>({ brand: null, ownHost: false });
export const useBrand = () => useContext(Context);

/** Aplica nome, logo e cor. Os temas escuros e de alto contraste mantêm as cores deles. */
export function BrandProvider({
  brand,
  ownHost = false,
  children,
}: {
  brand: Brand | null;
  /** A pessoa está no endereço da empresa, e não no site oficial. */
  ownHost?: boolean;
  children: ReactNode;
}) {
  if (!brand) return children;
  const { color } = brand;
  return (
    <Context.Provider value={{ brand, ownHost }}>
      <style>{`:root{--vj-navy:${color};--vj-blue:${color};--vj-blue-hover:color-mix(in srgb,${color} 82%,#000);--vj-blue-light:color-mix(in srgb,${color} 8%,#fff)}`}</style>
      <BrandNames name={brand.name} />
      {children}
    </Context.Provider>
  );
}
