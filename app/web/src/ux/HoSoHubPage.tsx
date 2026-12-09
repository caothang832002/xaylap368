// UX mục A.2: một chỗ vào hồ sơ. Năm đường dẫn cũ vẫn mở được.
import { ButtonLink, Card, PageHeader } from '../components/ui';
import { href } from '../router';
import { useWorkingProject } from '../layout/working-project';

const CARDS: { title: string; hint: string; path: (projectId: string | null) => string }[] = [
  { title: 'Hồ sơ dự án', hint: 'Cây thư mục hồ sơ của công trình đang chọn.', path: (id) => (id ? `du-an/${id}/kho-ho-so` : 'du-an') },
  { title: 'Kho hồ sơ', hint: 'Hồ sơ công ty và đơn vị.', path: () => 'kho-ho-so' },
  { title: 'Tìm hồ sơ', hint: 'Gõ để tìm trong kho, máy chủ chỉ trả phần bạn được xem.', path: () => 'tim-ho-so' },
  { title: 'Hồ sơ hoàn thành', hint: 'Danh mục hoàn thành, vật liệu và bản vẽ của công trình.', path: (id) => (id ? `du-an/${id}/ho-so` : 'du-an') },
  { title: 'Văn thư', hint: 'Sổ đến, sổ đi và văn bản nội bộ.', path: () => 'van-thu' },
];

export function HoSoHubPage() {
  const projectId = useWorkingProject();
  return (
    <section>
      <PageHeader title="Hồ sơ">Năm chỗ cũ gom về đây. Đường dẫn cũ vẫn mở được.</PageHeader>
      <div className="ux-ho-so">
        {CARDS.map((card) => (
          <Card key={card.title} title={card.title}>
            <p className="ui-chu-phu">{card.hint}</p>
            <ButtonLink href={href(card.path(projectId))}>Mở {card.title.toLowerCase()}</ButtonLink>
          </Card>
        ))}
      </div>
    </section>
  );
}
