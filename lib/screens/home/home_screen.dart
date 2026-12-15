import 'package:flutter/material.dart';
import 'package:flutter_bloc/flutter_bloc.dart';
import 'package:google_fonts/google_fonts.dart';
import '../../blocs/catalog/catalog_cubit.dart';
import '../../blocs/cart/cart_bloc.dart';
import '../../blocs/navigation/navigation_bloc.dart';
import '../../blocs/wishlist/wishlist_bloc.dart';
import '../../models/product.dart';
import '../../theme/app_theme.dart';
import '../../widgets/product_card.dart';
import '../../widgets/brand_logo.dart';
import '../product_detail/product_detail_screen.dart';
import '../visual_search/visual_search_screen.dart';

class HomeScreen extends StatefulWidget {
  const HomeScreen({super.key});

  @override
  State<HomeScreen> createState() => _HomeScreenState();
}

class _HomeScreenState extends State<HomeScreen> with TickerProviderStateMixin {
  String _selectedCategory = 'All';
  late AnimationController _bannerController;
  late Animation<double> _bannerFade;
  final ScrollController _scrollController = ScrollController();
  bool _isHeaderVisible = true;
  double _lastOffset = 0;

  @override
  void initState() {
    super.initState();
    _bannerController = AnimationController(
        vsync: this, duration: const Duration(milliseconds: 800));
    _bannerFade =
        CurvedAnimation(parent: _bannerController, curve: Curves.easeOut);
    _bannerController.forward();

    _scrollController.addListener(() {
      final currentOffset = _scrollController.offset;

      if (currentOffset <= 0) {
        if (!_isHeaderVisible) setState(() => _isHeaderVisible = true);
      } else if (currentOffset > _lastOffset && currentOffset > 80) {
        // Scrolling down
        if (_isHeaderVisible) setState(() => _isHeaderVisible = false);
      } else if (currentOffset < _lastOffset) {
        // Scrolling up
        if (!_isHeaderVisible) setState(() => _isHeaderVisible = true);
      }
      _lastOffset = currentOffset;
    });
  }

  @override
  void dispose() {
    _bannerController.dispose();
    _scrollController.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    return BlocBuilder<CatalogCubit, CatalogState>(
      builder: (context, catalogState) {
        final categories = ['All', ...catalogState.categories];
        final selectedCategory =
            categories.contains(_selectedCategory) ? _selectedCategory : 'All';
        final filteredProducts = catalogState.byCategory(selectedCategory);
        final showInitialLoader =
            catalogState.status == CatalogStatus.loading &&
                catalogState.products.isEmpty;
        final showFatalError = catalogState.status == CatalogStatus.failure &&
            catalogState.products.isEmpty;

        return Scaffold(
          backgroundColor: AppTheme.background,
          body: Stack(
            children: [
              if (showInitialLoader)
                _buildLoadingState()
              else if (showFatalError)
                _buildErrorState(context)
              else
                CustomScrollView(
                  controller: _scrollController,
                  slivers: [
                    const SliverToBoxAdapter(child: SizedBox(height: 140)),
                    SliverToBoxAdapter(child: _buildHeroBanner()),
                    SliverToBoxAdapter(child: _buildFeatureStrip()),
                    if (catalogState.message != null)
                      SliverToBoxAdapter(
                        child: _buildCatalogStatusBanner(catalogState.message!),
                      ),
                    SliverToBoxAdapter(
                      child: _buildSaleSection(catalogState.saleProducts),
                    ),
                    SliverToBoxAdapter(
                      child: _buildCategoryBanners(
                        catalogState.categories,
                        catalogState.products,
                      ),
                    ),
                    SliverToBoxAdapter(
                      child: _buildSectionHeader(
                        'All Products',
                        'Global finds, selected for life in Ghana',
                        onSeeAll: () => context
                            .read<NavigationBloc>()
                            .add(const NavigateTo(1)),
                      ),
                    ),
                    SliverToBoxAdapter(
                      child: _buildCategoryTabs(categories, selectedCategory),
                    ),
                    SliverPadding(
                      padding: const EdgeInsets.symmetric(
                        horizontal: 16,
                        vertical: 8,
                      ),
                      sliver: SliverGrid(
                        delegate: SliverChildBuilderDelegate(
                          (context, i) => ProductCard(
                            product: filteredProducts[i],
                            onTap: () =>
                                _openProduct(context, filteredProducts[i]),
                          ),
                          childCount: filteredProducts.length > 4
                              ? 4
                              : filteredProducts.length,
                        ),
                        gridDelegate:
                            const SliverGridDelegateWithFixedCrossAxisCount(
                          crossAxisCount: 2,
                          crossAxisSpacing: 12,
                          mainAxisSpacing: 12,
                          childAspectRatio: 0.62,
                        ),
                      ),
                    ),
                    const SliverToBoxAdapter(child: SizedBox(height: 110)),
                  ],
                ),
              _buildFloatingHeader(catalogState.products),
            ],
          ),
        );
      },
    );
  }

  Widget _buildFloatingHeader(List<Product> products) {
    final topPadding = MediaQuery.of(context).padding.top;
    return AnimatedPositioned(
      duration: const Duration(milliseconds: 300),
      top: _isHeaderVisible ? 0 : -(topPadding + 100),
      left: 0,
      right: 0,
      child: Container(
        padding: EdgeInsets.fromLTRB(16, topPadding + 10, 16, 15),
        decoration: BoxDecoration(
          color: AppTheme.background.withValues(alpha: 0.95),
          boxShadow: [
            if (_lastOffset > 10)
              BoxShadow(
                color: Colors.black.withValues(alpha: 0.05),
                blurRadius: 10,
                offset: const Offset(0, 4),
              ),
          ],
        ),
        child: Row(
          children: [
            const GlobaCartMark(size: 42),
            const SizedBox(width: 10),
            Expanded(
              child: GestureDetector(
                onTap: () => _showSearch(context, products),
                child: Container(
                  height: 48,
                  padding: const EdgeInsets.symmetric(horizontal: 16),
                  decoration: BoxDecoration(
                    color: AppTheme.surface,
                    borderRadius: BorderRadius.circular(15),
                    border: Border.all(color: AppTheme.divider),
                  ),
                  child: Row(
                    children: [
                      const Icon(Icons.search,
                          color: AppTheme.textMed, size: 22),
                      const SizedBox(width: 12),
                      Expanded(
                        child: Text(
                          'Search GlobaCart...',
                          overflow: TextOverflow.ellipsis,
                          style: GoogleFonts.kumbhSans(
                            color: AppTheme.textMed,
                            fontSize: 14,
                          ),
                        ),
                      ),
                      Semantics(
                        button: true,
                        label: 'Search by photo',
                        child: GestureDetector(
                          behavior: HitTestBehavior.opaque,
                          onTap: () => startVisualSearch(context),
                          child: const Padding(
                            padding: EdgeInsets.fromLTRB(10, 10, 0, 10),
                            child: Icon(Icons.photo_camera_outlined,
                                color: AppTheme.primary, size: 22),
                          ),
                        ),
                      ),
                    ],
                  ),
                ),
              ),
            ),
            const SizedBox(width: 12),
            BlocBuilder<CartBloc, CartState>(
              builder: (context, state) => _buildCartAction(state),
            ),
          ],
        ),
      ),
    );
  }

  Widget _buildCartAction(CartState state) {
    return Stack(
      children: [
        IconButton(
          icon:
              const Icon(Icons.shopping_cart_outlined, color: AppTheme.primary),
          onPressed: () =>
              context.read<NavigationBloc>().add(const NavigateTo(3)),
        ),
        if (state.totalItems > 0)
          Positioned(
            right: 6,
            top: 6,
            child: Container(
              width: 18,
              height: 18,
              decoration: const BoxDecoration(
                color: AppTheme.accent,
                shape: BoxShape.circle,
              ),
              child: Center(
                child: Text(
                  '${state.totalItems}',
                  style: GoogleFonts.kumbhSans(
                      fontSize: 10,
                      fontWeight: FontWeight.w700,
                      color: AppTheme.primary),
                ),
              ),
            ),
          ),
      ],
    );
  }

  Widget _buildHeroBanner() {
    return FadeTransition(
      opacity: _bannerFade,
      child: Container(
        margin: const EdgeInsets.fromLTRB(16, 0, 16, 20),
        height: 240,
        decoration: BoxDecoration(
          color: AppTheme.primary,
          borderRadius: BorderRadius.circular(16),
        ),
        child: ClipRRect(
          borderRadius: BorderRadius.circular(16),
          child: Stack(
            children: [
              // Background pattern
              Positioned.fill(
                child: CustomPaint(painter: _HeroPainter()),
              ),
              SingleChildScrollView(
                physics: const NeverScrollableScrollPhysics(),
                child: Padding(
                  padding: const EdgeInsets.all(28),
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    mainAxisAlignment: MainAxisAlignment.center,
                    children: [
                      Container(
                        padding: const EdgeInsets.symmetric(
                            horizontal: 10, vertical: 4),
                        decoration: BoxDecoration(
                          color: AppTheme.accent.withValues(alpha: 0.2),
                          borderRadius: BorderRadius.circular(4),
                          border: Border.all(
                              color: AppTheme.accent.withValues(alpha: 0.5)),
                        ),
                        child: Text(
                          'SHOP GLOBAL, PAY LOCAL',
                          style: GoogleFonts.kumbhSans(
                            color: AppTheme.accent,
                            fontSize: 10,
                            fontWeight: FontWeight.w700,
                            letterSpacing: 2,
                          ),
                        ),
                      ),
                      const SizedBox(height: 12),
                      Text(
                        'The world\nin your\ncart',
                        style: GoogleFonts.kumbhSans(
                          color: Colors.white,
                          fontSize: 30,
                          fontWeight: FontWeight.w700,
                          height: 1.2,
                        ),
                      ),
                      const SizedBox(height: 16),
                      GestureDetector(
                        onTap: () => context
                            .read<NavigationBloc>()
                            .add(const NavigateTo(1)),
                        child: Container(
                          padding: const EdgeInsets.symmetric(
                              horizontal: 20, vertical: 10),
                          decoration: BoxDecoration(
                            color: AppTheme.accent,
                            borderRadius: BorderRadius.circular(6),
                          ),
                          child: Text(
                            'SHOP NOW',
                            style: GoogleFonts.kumbhSans(
                              color: AppTheme.primary,
                              fontSize: 12,
                              fontWeight: FontWeight.w700,
                              letterSpacing: 1.5,
                            ),
                          ),
                        ),
                      ),
                    ],
                  ),
                ),
              ),
              // Decorative bag icon
              Positioned(
                right: -10,
                bottom: -10,
                child: Icon(
                  Icons.shopping_bag,
                  size: 160,
                  color: Colors.white.withValues(alpha: 0.05),
                ),
              ),
              Positioned(
                right: 24,
                top: 20,
                child: Icon(
                  Icons.star,
                  size: 16,
                  color: AppTheme.accent.withValues(alpha: 0.6),
                ),
              ),
              Positioned(
                right: 60,
                bottom: 40,
                child: Icon(
                  Icons.star,
                  size: 10,
                  color: AppTheme.accent.withValues(alpha: 0.4),
                ),
              ),
            ],
          ),
        ),
      ),
    );
  }

  Widget _buildFeatureStrip() {
    final features = [
      (Icons.local_shipping_outlined, 'Free\nShipping'),
      (Icons.verified_outlined, '100%\nAuthentic'),
      (Icons.headset_mic_outlined, '24/7\nSupport'),
    ];
    return Container(
      margin: const EdgeInsets.fromLTRB(16, 0, 16, 24),
      padding: const EdgeInsets.symmetric(vertical: 16),
      decoration: BoxDecoration(
        color: AppTheme.surface,
        borderRadius: BorderRadius.circular(12),
        boxShadow: [
          BoxShadow(
            color: Colors.black.withValues(alpha: 0.04),
            blurRadius: 8,
          ),
        ],
      ),
      child: Row(
        children: features
            .map((f) => Expanded(
                  child: Column(
                    children: [
                      Icon(f.$1, color: AppTheme.accent, size: 22),
                      const SizedBox(height: 6),
                      Text(
                        f.$2,
                        textAlign: TextAlign.center,
                        style: GoogleFonts.kumbhSans(
                          fontSize: 10,
                          fontWeight: FontWeight.w600,
                          color: AppTheme.textMed,
                          height: 1.3,
                        ),
                      ),
                    ],
                  ),
                ))
            .toList(),
      ),
    );
  }

  Widget _buildCatalogStatusBanner(String message) {
    return Container(
      margin: const EdgeInsets.fromLTRB(16, 0, 16, 20),
      padding: const EdgeInsets.all(14),
      decoration: BoxDecoration(
        color: AppTheme.accent.withValues(alpha: 0.18),
        borderRadius: BorderRadius.circular(12),
      ),
      child: Row(
        children: [
          const Icon(Icons.cloud_off_outlined, color: AppTheme.primary),
          const SizedBox(width: 10),
          Expanded(
            child: Text(
              message,
              style: GoogleFonts.kumbhSans(
                fontSize: 12,
                color: AppTheme.textDark,
                fontWeight: FontWeight.w600,
              ),
            ),
          ),
        ],
      ),
    );
  }

  Widget _buildSaleSection(List<Product> saleProducts) {
    if (saleProducts.isEmpty) return const SizedBox();
    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        _buildSectionHeader(
            "This Week's Sales", 'Grab the best deals before they run out'),
        SizedBox(
          height: 280,
          child: ListView.builder(
            scrollDirection: Axis.horizontal,
            padding: const EdgeInsets.symmetric(horizontal: 16),
            itemCount: saleProducts.length,
            itemBuilder: (context, i) => SizedBox(
              width: 180,
              child: Padding(
                padding: const EdgeInsets.only(right: 12),
                child: ProductCard(
                  product: saleProducts[i],
                  compact: true,
                  onTap: () => _openProduct(context, saleProducts[i]),
                ),
              ),
            ),
          ),
        ),
        const SizedBox(height: 24),
      ],
    );
  }

  Widget _buildCategoryBanners(
    List<String> categories,
    List<Product> products,
  ) {
    if (categories.isEmpty) {
      return const SizedBox.shrink();
    }

    final featuredCategories = categories.take(2).toList();
    final bannerColors = [AppTheme.primary, AppTheme.badge];
    final bannerIcons = [
      Icons.shopping_bag_outlined,
      Icons.watch_outlined,
    ];

    return Padding(
      padding: const EdgeInsets.fromLTRB(16, 0, 16, 24),
      child: Row(
        children: [
          for (int index = 0; index < featuredCategories.length; index++) ...[
            if (index > 0) const SizedBox(width: 12),
            Expanded(
              child: _buildCategoryBanner(
                featuredCategories[index],
                '${products.where((product) => product.category == featuredCategories[index]).length} Products',
                bannerColors[index % bannerColors.length],
                bannerIcons[index % bannerIcons.length],
              ),
            ),
          ],
        ],
      ),
    );
  }

  Widget _buildCategoryBanner(
      String title, String subtitle, Color color, IconData icon) {
    return GestureDetector(
      onTap: () {
        setState(() => _selectedCategory = title);
      },
      child: Container(
        height: 100,
        decoration: BoxDecoration(
          color: color,
          borderRadius: BorderRadius.circular(12),
        ),
        padding: const EdgeInsets.all(16),
        child: Row(
          children: [
            Icon(icon, color: Colors.white.withValues(alpha: 0.3), size: 40),
            const SizedBox(width: 10),
            Expanded(
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                mainAxisAlignment: MainAxisAlignment.center,
                children: [
                  Text(
                    title,
                    maxLines: 1,
                    overflow: TextOverflow.ellipsis,
                    style: GoogleFonts.kumbhSans(
                      color: Colors.white,
                      fontSize: 16,
                      fontWeight: FontWeight.w700,
                    ),
                  ),
                  Text(
                    subtitle,
                    maxLines: 1,
                    overflow: TextOverflow.ellipsis,
                    style: GoogleFonts.kumbhSans(
                      color: Colors.white.withValues(alpha: 0.7),
                      fontSize: 11,
                    ),
                  ),
                ],
              ),
            ),
          ],
        ),
      ),
    );
  }

  Widget _buildSectionHeader(String title, String subtitle,
      {VoidCallback? onSeeAll}) {
    return Padding(
      padding: const EdgeInsets.fromLTRB(16, 0, 16, 16),
      child: Row(
        crossAxisAlignment: CrossAxisAlignment.end,
        children: [
          Expanded(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(title,
                    style: GoogleFonts.kumbhSans(
                        fontSize: 26, fontWeight: FontWeight.w700)),
                if (subtitle.isNotEmpty)
                  Text(subtitle,
                      style: GoogleFonts.kumbhSans(
                          fontSize: 12, color: AppTheme.textMed)),
              ],
            ),
          ),
          if (onSeeAll != null)
            TextButton(
              onPressed: onSeeAll,
              child: Text(
                'See all',
                style: GoogleFonts.kumbhSans(
                  fontWeight: FontWeight.w700,
                  color: AppTheme.primary,
                ),
              ),
            ),
        ],
      ),
    );
  }

  Widget _buildCategoryTabs(
    List<String> categories,
    String selectedCategory,
  ) {
    return SizedBox(
      height: 40,
      child: ListView.builder(
        scrollDirection: Axis.horizontal,
        padding: const EdgeInsets.symmetric(horizontal: 16),
        itemCount: categories.length,
        itemBuilder: (context, i) {
          final cat = categories[i];
          final selected = cat == selectedCategory;
          return GestureDetector(
            onTap: () => setState(() => _selectedCategory = cat),
            child: AnimatedContainer(
              duration: const Duration(milliseconds: 200),
              margin: const EdgeInsets.only(right: 8),
              padding: const EdgeInsets.symmetric(horizontal: 18, vertical: 8),
              decoration: BoxDecoration(
                color: selected ? AppTheme.primary : AppTheme.surface,
                borderRadius: BorderRadius.circular(20),
                border: Border.all(
                  color: selected ? AppTheme.primary : AppTheme.divider,
                ),
              ),
              child: Text(
                cat,
                style: GoogleFonts.kumbhSans(
                  fontSize: 12,
                  fontWeight: FontWeight.w600,
                  color: selected ? Colors.white : AppTheme.textMed,
                ),
              ),
            ),
          );
        },
      ),
    );
  }

  void _openProduct(BuildContext context, Product product) =>
      openProduct(context, product);

  void _showSearch(BuildContext context, List<Product> products) {
    showSearch(
      context: context,
      delegate: _ProductSearchDelegate(
        products: products,
        onProductTap: (p) => _openProduct(context, p),
        cartBloc: context.read<CartBloc>(),
        wishlistBloc: context.read<WishlistBloc>(),
      ),
    );
  }

  Widget _buildLoadingState() {
    return const Center(
      child: CircularProgressIndicator(color: AppTheme.primary),
    );
  }

  Widget _buildErrorState(BuildContext context) {
    return Center(
      child: Padding(
        padding: const EdgeInsets.symmetric(horizontal: 32),
        child: Column(
          mainAxisAlignment: MainAxisAlignment.center,
          children: [
            const Icon(
              Icons.wifi_tethering_error_rounded,
              size: 48,
              color: AppTheme.textLight,
            ),
            const SizedBox(height: 16),
            Text(
              'We could not load the catalog.',
              textAlign: TextAlign.center,
              style: GoogleFonts.kumbhSans(
                fontSize: 18,
                fontWeight: FontWeight.w700,
              ),
            ),
            const SizedBox(height: 10),
            Text(
              'Check that the Next.js backend is running, then try again.',
              textAlign: TextAlign.center,
              style: GoogleFonts.kumbhSans(color: AppTheme.textMed),
            ),
            const SizedBox(height: 18),
            ElevatedButton(
              onPressed: () => context.read<CatalogCubit>().loadCatalog(),
              child: const Text('RETRY'),
            ),
          ],
        ),
      ),
    );
  }
}

class _HeroPainter extends CustomPainter {
  @override
  void paint(Canvas canvas, Size size) {
    final paint = Paint()
      ..color = AppTheme.accent.withValues(alpha: 0.08)
      ..style = PaintingStyle.stroke
      ..strokeWidth = 1;
    for (int i = 0; i < 6; i++) {
      canvas.drawCircle(
          Offset(size.width * 0.85, size.height * 0.5), 40.0 + i * 25, paint);
    }
  }

  @override
  bool shouldRepaint(_) => false;
}

class _ProductSearchDelegate extends SearchDelegate<Product?> {
  final List<Product> products;
  final void Function(Product) onProductTap;
  final CartBloc cartBloc;
  final WishlistBloc wishlistBloc;

  _ProductSearchDelegate({
    required this.products,
    required this.onProductTap,
    required this.cartBloc,
    required this.wishlistBloc,
  });

  @override
  String get searchFieldLabel => 'Search bags, accessories...';

  @override
  TextStyle get searchFieldStyle =>
      GoogleFonts.kumbhSans(fontSize: 14, color: AppTheme.textDark);

  @override
  List<Widget> buildActions(BuildContext context) => [
        if (query.isNotEmpty)
          IconButton(
            icon: const Icon(Icons.clear, color: AppTheme.primary),
            onPressed: () => query = '',
          ),
      ];

  @override
  Widget buildLeading(BuildContext context) => IconButton(
        icon: const Icon(Icons.arrow_back, color: AppTheme.primary),
        onPressed: () => close(context, null),
      );

  @override
  Widget buildResults(BuildContext context) => _buildSearchResults(context);

  @override
  Widget buildSuggestions(BuildContext context) => _buildSearchResults(context);

  Widget _buildSearchResults(BuildContext context) {
    final results = query.isEmpty
        ? products
        : products
            .where((p) =>
                p.name.toLowerCase().contains(query.toLowerCase()) ||
                p.category.toLowerCase().contains(query.toLowerCase()))
            .toList();

    if (results.isEmpty) {
      return Center(
        child: Column(
          mainAxisAlignment: MainAxisAlignment.center,
          children: [
            const Icon(Icons.search_off, size: 64, color: AppTheme.textLight),
            const SizedBox(height: 16),
            Text('No products found for "$query"',
                style: GoogleFonts.kumbhSans(color: AppTheme.textMed)),
          ],
        ),
      );
    }

    return MultiBlocProvider(
      providers: [
        BlocProvider.value(value: cartBloc),
        BlocProvider.value(value: wishlistBloc),
      ],
      child: GridView.builder(
        padding: const EdgeInsets.fromLTRB(16, 16, 16, 110),
        gridDelegate: const SliverGridDelegateWithFixedCrossAxisCount(
          crossAxisCount: 2,
          crossAxisSpacing: 12,
          mainAxisSpacing: 12,
          childAspectRatio: 0.62,
        ),
        itemCount: results.length,
        itemBuilder: (_, i) => ProductCard(
          product: results[i],
          onTap: () {
            close(context, null);
            onProductTap(results[i]);
          },
        ),
      ),
    );
  }
}
