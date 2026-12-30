export function PageTitle({ title, children }) {
  return (
    <div className="mb-5 flex flex-wrap items-center justify-between gap-2">
      <h1 className="text-2xl">{title}</h1>
      {children}
    </div>
  );
}

export function ComingSoon({ title, text }) {
  return (
    <>
      <PageTitle title={title} />
      <div className="rounded-2xl border border-dashed border-line p-10 text-center text-mut">{text || 'This page is built in a later phase.'}</div>
    </>
  );
}
