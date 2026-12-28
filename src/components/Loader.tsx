import styles from "./Loader.module.css";

type LoaderProps = {
  label?: string;
  contained?: boolean;
};

export default function Loader({ label = "Loading...", contained = false }: LoaderProps) {
  return (
    <div className={contained ? styles.wrapContained : styles.wrap} role="status" aria-live="polite">
      <div className={styles.stage} aria-hidden="true">
        <span className={styles.halo} />
        <span className={styles.vortexOuter} />
        <span className={styles.vortexInner} />
        <span className={styles.horizon} />
        <span className={styles.photonRing} />
        <span className={styles.diskGlow} />
        <span className={styles.disk} />
      </div>
      <p className={styles.label}>{label}</p>
    </div>
  );
}
