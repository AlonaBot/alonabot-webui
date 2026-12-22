import type { JSX, ReactNode } from 'react';
import { Plug } from 'lucide-react';
import type { ConfiguredProvider } from './modelConfig';
import styles from './Models.module.css';
import { providerBrand, type ProviderBrand } from './providerBrands';

type LogoProvider = Pick<ConfiguredProvider, 'name' | 'base_url' | 'protocol'>;

/** BrandLogo 显示品牌图标，没有品牌时显示 fallback。名称由相邻文字给出，图标对读屏隐藏。 */
export function BrandLogo({ brand, fallback }: { readonly brand?: ProviderBrand; readonly fallback: ReactNode }): JSX.Element {
  return <span className={styles.brandLogo} style={brand && { background: brand.background ?? '#fff' }} aria-hidden="true">
    {brand ? <svg viewBox="0 0 24 24" width="18" height="18" fill={brand.color} fillRule="evenodd" aria-hidden="true"><path d={brand.path} /></svg> : fallback}
  </span>;
}

/** ProviderLogo 显示提供商的品牌图标，自定义或识别不出的提供商显示插头图标。 */
export function ProviderLogo({ provider }: { readonly provider: LogoProvider }): JSX.Element {
  return <BrandLogo brand={providerBrand(provider.base_url, provider.protocol)} fallback={<Plug size={15} />} />;
}

/** ProviderLabel 把品牌图标与名称排成一行，用于下拉选项。 */
export function ProviderLabel({ provider }: { readonly provider: LogoProvider }): JSX.Element {
  return <span className="inline-flex min-w-0 items-center gap-2"><ProviderLogo provider={provider} /><span className="truncate">{provider.name}</span></span>;
}
