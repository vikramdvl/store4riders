import { describe, it, expect, vi, beforeEach } from 'vitest';
import { CategoryService } from '../category.service';
import { CategoryRepository } from '../category.repository';
import * as redis from '../../../core/cache/redis';
import { ValidationError, NotFoundError } from '../../../core/errors/AppError';

vi.mock('../category.repository');
vi.mock('../../../core/cache/redis');

describe('CategoryService — Comprehensive Unit Tests', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  describe('1. Category Tree & Submenu Hierarchy', () => {
    it('should build a nested tree from flat categories with child submenus', async () => {
      const mockCategories = [
        { _id: '1', name: 'Helmets', slug: 'helmets' },
        { _id: '2', name: 'Full Face Helmets', slug: 'full-face-helmets', parentId: '1' },
        { _id: '3', name: 'Riding Jackets', slug: 'riding-jackets' },
      ];
      
      vi.mocked(redis.getCache).mockResolvedValue(null);
      vi.mocked(CategoryRepository.findAll).mockResolvedValue(mockCategories as any);
      
      const tree = await CategoryService.getCategoryTree();
      
      expect(tree).toHaveLength(2);
      expect(tree[0].name).toBe('Helmets');
      expect(tree[0].children).toHaveLength(1);
      expect(tree[0].children[0].name).toBe('Full Face Helmets');
      expect(tree[1].name).toBe('Riding Jackets');
      expect(tree[1].children).toHaveLength(0);
      
      expect(redis.setCache).toHaveBeenCalled();
    });

    it('should return cached tree if available in Redis', async () => {
      const mockTree = [{ id: '1', name: 'Cached', children: [] }];
      vi.mocked(redis.getCache).mockResolvedValue(mockTree);
      
      const tree = await CategoryService.getCategoryTree();
      
      expect(tree).toBe(mockTree);
      expect(CategoryRepository.findAll).not.toHaveBeenCalled();
    });

    it('should resolve custom heroCategoryIds into full category objects', async () => {
      const mockCategories = [
        { _id: 'root_helmets', name: 'Helmets', slug: 'helmets', heroCategoryIds: ['sub_ff', 'sub_mod'] },
        { _id: 'sub_ff', name: 'Full Face', slug: 'full-face', parentId: 'root_helmets', image: 'ff.webp' },
        { _id: 'sub_mod', name: 'Modular', slug: 'modular', parentId: 'root_helmets', image: 'mod.webp' },
        { _id: 'sub_open', name: 'Open Face', slug: 'open-face', parentId: 'root_helmets', image: 'open.webp' },
      ];

      vi.mocked(redis.getCache).mockResolvedValue(null);
      vi.mocked(CategoryRepository.findAll).mockResolvedValue(mockCategories as any);

      const tree = await CategoryService.getCategoryTree();
      expect(tree[0].heroCategories).toHaveLength(2);
      expect(tree[0].heroCategories[0].name).toBe('Full Face');
      expect(tree[0].heroCategories[1].name).toBe('Modular');
    });

    it('should NOT populate heroCategories if heroCategoryIds is not defined or empty', async () => {
      const mockCategories = [
        { _id: 'root_helmets', name: 'Helmets', slug: 'helmets' },
        { _id: 'sub_ff', name: 'Full Face', slug: 'full-face', parentId: 'root_helmets', image: 'ff.webp' },
        { _id: 'sub_mod', name: 'Modular', slug: 'modular', parentId: 'root_helmets', image: 'mod.webp' },
      ];

      vi.mocked(redis.getCache).mockResolvedValue(null);
      vi.mocked(CategoryRepository.findAll).mockResolvedValue(mockCategories as any);

      const tree = await CategoryService.getCategoryTree();
      expect(tree[0].heroCategories).toEqual([]);
    });
  });

  describe('2. Slug Resolution & Aliases', () => {
    it('should resolve category by exact slug', async () => {
      const mockCat = { _id: '1', name: 'Helmets', slug: 'helmets' };
      vi.mocked(CategoryRepository.findBySlug).mockResolvedValue(mockCat as any);

      const result = await CategoryService.getCategoryBySlug('helmets');
      expect(result).toEqual(mockCat);
      expect(CategoryRepository.findBySlug).toHaveBeenCalledWith('helmets');
    });

    it('should resolve singular slug to plural slug (e.g. helmet -> helmets)', async () => {
      const mockCat = { _id: '1', name: 'Helmets', slug: 'helmets' };
      vi.mocked(CategoryRepository.findBySlug)
        .mockResolvedValueOnce(null) // first try: 'helmet'
        .mockResolvedValueOnce(mockCat as any); // second try: 'helmets'

      const result = await CategoryService.getCategoryBySlug('helmet');
      expect(result).toEqual(mockCat);
      expect(CategoryRepository.findBySlug).toHaveBeenCalledWith('helmets');
    });

    it('should strip .html extensions automatically', async () => {
      const mockCat = { _id: '1', name: 'Full Face', slug: 'full-face-helmets' };
      vi.mocked(CategoryRepository.findBySlug).mockResolvedValue(mockCat as any);

      await CategoryService.getCategoryBySlug('full-face-helmets.html');
      expect(CategoryRepository.findBySlug).toHaveBeenCalledWith('full-face-helmets');
    });
  });

  describe('3. Circular Hierarchy & Validation Guards', () => {
    it('should throw ValidationError if category is set as its own parent', async () => {
      await expect(
        CategoryService.updateCategory('cat_123', { parentId: 'cat_123' })
      ).rejects.toThrow(ValidationError);
    });

    it('should throw ValidationError if descendant is set as parent (circular hierarchy)', async () => {
      const allMockCategories = [
        { _id: 'root_helmets', name: 'Helmets' },
        { _id: 'sub_ff', name: 'Full Face', parentId: 'root_helmets' },
        { _id: 'sub_carbon', name: 'Carbon Full Face', parentId: 'sub_ff' },
      ];
      vi.mocked(CategoryRepository.findAll).mockResolvedValue(allMockCategories as any);

      // Attempt to make "root_helmets" a child of its own grandchild "sub_carbon"
      await expect(
        CategoryService.updateCategory('root_helmets', { parentId: 'sub_carbon' })
      ).rejects.toThrow(ValidationError);
    });
  });

  describe('4. Orphan Subcategory Prevention on Delete', () => {
    it('should promote child subcategories to parent or root on category deletion', async () => {
      const parentCat = { _id: 'parent_1', name: 'Helmets', parentId: undefined };
      vi.mocked(CategoryRepository.findById).mockResolvedValue(parentCat as any);
      vi.mocked(CategoryRepository.updateMany).mockResolvedValue(undefined as any);
      vi.mocked(CategoryRepository.delete).mockResolvedValue(undefined as any);

      await CategoryService.deleteCategory('parent_1');

      // Direct children should be promoted to undefined (root)
      expect(CategoryRepository.updateMany).toHaveBeenCalledWith(
        { parentId: 'parent_1' },
        { parentId: undefined }
      );
      expect(CategoryRepository.delete).toHaveBeenCalledWith('parent_1');
      expect(redis.deleteCache).toHaveBeenCalledWith('category_tree_v2');
    });
  });

  describe('5. Slug Sanitization & Unique Collision Prevention', () => {
    it('should throw ConflictError if slug already exists', async () => {
      vi.mocked(CategoryRepository.findBySlug).mockResolvedValueOnce({ _id: 'existing', name: 'Gloves', slug: 'gloves' } as any);

      await expect(
        CategoryService.createCategory({ name: 'Gloves', slug: 'gloves' })
      ).rejects.toThrow("Category with slug 'gloves' already exists");
    });

    it('should revive a soft-deleted template category when recreated with the same slug', async () => {
      vi.mocked(CategoryRepository.findBySlug).mockResolvedValueOnce({
        _id: 'cleaners_tombstone',
        name: 'Helmet Cleaners',
        slug: 'helmet-cleaners',
        isDeleted: true,
      } as any);
      vi.mocked(CategoryRepository.update).mockResolvedValueOnce({
        _id: 'cleaners_tombstone',
        name: 'Helmet Cleaners',
        slug: 'helmet-cleaners',
        isDeleted: false,
        includeInMenu: true,
      } as any);

      const created = await CategoryService.createCategory({
        name: 'Helmet Cleaners',
        slug: 'helmet-cleaners',
        includeInMenu: true,
      });

      expect(CategoryRepository.update).toHaveBeenCalledWith(
        'cleaners_tombstone',
        expect.objectContaining({ slug: 'helmet-cleaners', isDeleted: false })
      );
      expect(created.isDeleted).toBe(false);
    });
  });

  describe('6. Slug-Based Parent Resolution & Template Soft Delete', () => {
    it('should resolve slug-based parentIds and preserve categories mapped to external template parents', async () => {
      const mockCategories = [
        { _id: 'ff_id', name: 'Full Face Helmets', slug: 'full-face-helmets' },
        { _id: 'smk_id', name: 'SMK Gullwing helmets', slug: 'smk-gullwing-helmets', parentId: 'full-face-helmets' },
        { _id: 'cam_id', name: 'Action Cameras', slug: 'action-cameras', parentId: 'gadgets' },
      ];

      vi.mocked(redis.getCache).mockResolvedValue(null);
      vi.mocked(CategoryRepository.findAll).mockResolvedValue(mockCategories as any);

      const tree = await CategoryService.getCategoryTree();

      const fullFace = tree.find((c: any) => c.slug === 'full-face-helmets');
      expect(fullFace?.children.map((c: any) => c.slug)).toContain('smk-gullwing-helmets');

      const actionCams = tree.find((c: any) => c.slug === 'action-cameras');
      expect(actionCams).toBeDefined();
      expect(actionCams.parentId).toBe('gadgets');
    });

    it('should soft-delete template category without affecting unrelated alias documents and exclude it from getCategoryBySlug', async () => {
      vi.mocked(CategoryRepository.findExactBySlug).mockResolvedValueOnce({
        _id: '672cb0a123456789abcdef55',
        name: 'Helmet Cleaners',
        slug: 'helmet-cleaners',
      } as any);
      vi.mocked(CategoryRepository.findById).mockResolvedValueOnce({
        _id: '672cb0a123456789abcdef55',
        name: 'Helmet Cleaners',
        slug: 'helmet-cleaners',
      } as any);
      vi.mocked(CategoryRepository.updateMany).mockResolvedValue(undefined as any);
      vi.mocked(CategoryRepository.update).mockResolvedValueOnce({
        _id: '672cb0a123456789abcdef55',
        name: 'Helmet Cleaners',
        slug: 'helmet-cleaners',
        includeInMenu: false,
        isDeleted: true,
      } as any);

      await CategoryService.softDeleteTemplateCategory(
        '672cb0a123456789abcdef55',
        'helmet-cleaners',
        'Helmet Cleaners'
      );

      expect(CategoryRepository.update).toHaveBeenCalledWith(
        '672cb0a123456789abcdef55',
        expect.objectContaining({
          includeInMenu: false,
          isDeleted: true,
          parentId: '',
        })
      );

      vi.mocked(redis.getCache).mockResolvedValueOnce(null);
      vi.mocked(CategoryRepository.findBySlug).mockResolvedValueOnce({
        _id: '672cb0a123456789abcdef55',
        name: 'Helmet Cleaners',
        slug: 'helmet-cleaners',
        isDeleted: true,
      } as any);

      const resolved = await CategoryService.getCategoryBySlug('helmet-cleaners');
      expect(resolved).toBeNull();
    });
  });

  describe('7. Alias Safety & Clearing Description / FAQs on Save', () => {
    it('does NOT throw false ConflictError when findBySlug matches only an unrelated alias doc', async () => {
      vi.mocked(CategoryRepository.findBySlug).mockResolvedValueOnce({
        _id: 'other_alias_doc',
        name: 'Short Biking Boots',
        slug: 'short-biking-boots',
      } as any);
      vi.mocked(CategoryRepository.findExactBySlug).mockResolvedValueOnce(null);
      vi.mocked(CategoryRepository.update).mockResolvedValueOnce({
        _id: 'new_shoes_doc',
        name: 'Sports Riding Shoes',
        slug: 'sports-riding-shoes',
        description: '<p>Sports riding shoes guide</p>',
        faqs: [{ question: 'Are they CE certified?', answer: 'Yes.' }],
      } as any);

      const updated = await CategoryService.updateCategory('sports-riding-shoes', {
        name: 'Sports Riding Shoes',
        slug: 'sports-riding-shoes',
        description: '<p>Sports riding shoes guide</p>',
        faqs: [{ question: 'Are they CE certified?', answer: 'Yes.' }],
      });

      expect(updated.slug).toBe('sports-riding-shoes');
      expect(CategoryRepository.update).toHaveBeenCalledWith(
        'sports-riding-shoes',
        expect.objectContaining({
          slug: 'sports-riding-shoes',
          description: '<p>Sports riding shoes guide</p>',
          faqs: [{ question: 'Are they CE certified?', answer: 'Yes.' }],
        })
      );
    });

    it('preserves clearing description="" and faqs=[] while protecting existing image from empty strings', async () => {
      vi.mocked(CategoryRepository.findBySlug).mockResolvedValueOnce({
        _id: 'cat_edit_1',
        name: 'Riding Jackets',
        slug: 'riding-jackets',
      } as any);
      vi.mocked(CategoryRepository.findById).mockResolvedValueOnce({
        _id: 'cat_edit_1',
        name: 'Riding Jackets',
        slug: 'riding-jackets',
      } as any);
      vi.mocked(CategoryRepository.update).mockResolvedValueOnce({
        _id: 'cat_edit_1',
        name: 'Riding Jackets',
        slug: 'riding-jackets',
        description: '',
        faqs: [],
      } as any);

      await CategoryService.updateCategory('cat_edit_1', {
        name: 'Riding Jackets',
        slug: 'riding-jackets',
        description: '',
        faqs: [],
        image: '',
        bannerImage: '',
      });

      const passedUpdate = vi.mocked(CategoryRepository.update).mock.calls[0]?.[1] as any;
      expect(passedUpdate.description).toBe('');
      expect(passedUpdate.faqs).toEqual([]);
      expect('image' in passedUpdate).toBe(false);
      expect('bannerImage' in passedUpdate).toBe(false);
    });
  });
});
