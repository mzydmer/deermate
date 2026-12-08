import { SettingsSectionSurface } from "@/components/deermate/patterns/settings-surfaces";

export function SettingsSection({
  className,
  title,
  description,
  children,
}: {
  className?: string;
  title: React.ReactNode;
  description?: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <SettingsSectionSurface
      className={className}
      title={title}
      description={description}
    >
      {children}
    </SettingsSectionSurface>
  );
}
