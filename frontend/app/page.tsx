export default function Home() {
  return (
    <main className="mx-auto flex min-h-screen w-full max-w-3xl items-center px-6 py-16">
      <section className="w-full rounded-2xl border border-slate-200 bg-white p-8 sm:p-12">
        <p className="mb-3 text-sm font-semibold text-teal-800">
          Vinmec Hackathon K5 · E08
        </p>
        <h1 className="text-4xl font-bold tracking-tight sm:text-5xl">PhysioLens</h1>
        <p className="mt-4 max-w-prose text-lg text-slate-700">
          Prototype nghiên cứu theo dõi tầm vận động khớp bằng camera, bắt đầu
          với động tác gập và duỗi khuỷu tay.
        </p>
        <p className="mt-8 border-t border-slate-200 pt-5 text-sm text-slate-600">
          Giai đoạn 1 · Khởi tạo nền tảng
        </p>
      </section>
    </main>
  );
}
